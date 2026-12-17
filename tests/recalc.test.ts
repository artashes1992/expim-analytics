import { describe, expect, it } from 'vitest';
import { buildReceiptEvents, buildSaleEvent } from '../src/core/operations.ts';
import { sumRows, summarizeStock } from '../src/core/summary.ts';
import { ALL, makeLedger, rub } from './helpers.ts';

describe('Пересчёт после добавления операции', () => {
  it('новая продажа: себестоимость по FIFO, прибыль и остатки пересчитаны', async () => {
    const base = await makeLedger();
    const { events, errors } = buildSaleEvent(
      base,
      { date: '2026-12-08', marketplace: 'wb', productId: 1, qty: '1', unitPrice: '1600', commission: '160', logistics: '50', ads: '' },
      'T-SALE',
    );
    expect(errors).toEqual({});

    const ledger = await makeLedger(events);
    const t = sumRows(ledger.pnl(ALL));
    // Последняя единица Товара А — из партии 03.12 по 1000 ₽
    const sale = ledger.salesDetail(ALL).find((s) => s.external_id === 'T-SALE')!;
    expect(sale.cogs).toBe(rub(1000));
    expect(t.revenue).toBe(rub(6900 + 1600));
    expect(t.cogs).toBe(rub(4000 + 1000));
    expect(t.expenses).toBe(rub(1290 + 210));
    expect(t.profit).toBe(rub(1610 + 390)); // 1600 − 1000 − 210
    expect(summarizeStock(ledger.stock('2026-12-31')).value).toBe(rub(1800)); // остался только Товар Б
  });

  it('поступление задним числом меняет себестоимость уже прошедших продаж', async () => {
    const base = await makeLedger();
    const { events, errors } = buildReceiptEvents(base, { date: '2026-12-02', productId: 1, qty: '2', unitCost: '700' }, 'T-RCPT');
    expect(errors).toEqual({});

    const ledger = await makeLedger(events);
    const cogs = Object.fromEntries(ledger.salesDetail(ALL).map((s) => [s.sale_date, s.cogs]));
    expect(cogs['2026-12-05']).toBe(rub(800 + 700)); // было 800 + 1000
    expect(cogs['2026-12-06']).toBe(rub(700)); // было 1000
    expect(cogs['2026-12-07']).toBe(rub(1200)); // Товар Б не изменился

    const t = sumRows(ledger.pnl(ALL));
    expect(t.cogs).toBe(rub(3400));
    expect(t.profit).toBe(rub(2210));
    // Партия 03.12 (3 × 1000) теперь не тронута: остатки 3000 + 1800
    expect(summarizeStock(ledger.stock('2026-12-31')).value).toBe(rub(4800));
  });

  it('не даёт продать больше, чем есть, с учётом более поздних продаж', async () => {
    const base = await makeLedger();
    // На 04.12 на складе 4 шт. Товара А, но 05.12 и 06.12 продадут 3: свободна только 1.
    expect(base.availableToSell(1, '2026-12-04')).toBe(1);
    const tooMany = buildSaleEvent(
      base,
      { date: '2026-12-04', marketplace: 'ozon', productId: 1, qty: '2', unitPrice: '1500', commission: '', logistics: '', ads: '' },
      'T-X',
    );
    expect(tooMany.events).toEqual([]);
    expect(tooMany.errors.qty).toContain('не больше 1 шт.');

    expect(buildSaleEvent(base, { date: '2026-12-01', marketplace: 'wb', productId: 2, qty: '1', unitPrice: '900', commission: '', logistics: '', ads: '' }).errors.qty).toContain(
      'Нет остатка',
    );
  });
});

describe('Повторная загрузка из API', () => {
  it('та же выгрузка второй раз не создаёт дублей', async () => {
    const ledger = await makeLedger([{ kind: 'import', id: 'I1', feed: 'ozon', at: '2026-12-09 06:00' }]);
    const batch = ledger.batches().at(-1)!;
    expect(batch).toMatchObject({ rows_received: 8, rows_inserted: 0, rows_updated: 0, rows_unchanged: 8 });
    expect(ledger.salesDetail(ALL)).toHaveLength(3);
    expect(sumRows(ledger.pnl(ALL)).profit).toBe(rub(1610));
  });

  it('изменение задним числом обновляет запись, пишет журнал и пересчитывает прибыль', async () => {
    const ledger = await makeLedger([{ kind: 'import', id: 'I2', feed: 'wbRecalc', at: '2026-12-10 06:00' }]);
    expect(ledger.batches().at(-1)).toMatchObject({ rows_received: 4, rows_updated: 1, rows_unchanged: 3, rows_inserted: 0 });
    expect(ledger.changes().map((c) => [c.entity, c.field, c.old_value, c.new_value])).toEqual([['expenses', 'amount', '5000', '8000']]);
    const wb = ledger.pnl(ALL).find((r) => r.marketplace === 'wb')!;
    expect(wb.logistics).toBe(rub(80));
    expect(wb.profit).toBe(rub(170));
    expect(sumRows(ledger.pnl(ALL)).profit).toBe(rub(1580));
  });
});
