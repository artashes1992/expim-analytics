import { describe, expect, it } from 'vitest';
import { checkMovement, groupRows, sumRows, summarizeStock } from '../src/core/summary.ts';
import { ALL, makeLedger, rub } from './helpers.ts';

// Ожидаемые значения посчитаны вручную по таблицам задания (см. README, «Проверочные цифры»).
describe('Прибыль и маржинальность (SQL-отчёт report_pnl.sql)', () => {
  it('итоги по тестовым данным', async () => {
    const ledger = await makeLedger();
    const t = sumRows(ledger.pnl(ALL));
    expect(t.revenue).toBe(rub(6900)); // 3000 + 1500 + 2400
    expect(t.cogs).toBe(rub(4000)); // 1800 + 1000 + 1200
    expect(t.commission).toBe(rub(690)); // 300 + 150 + 240
    expect(t.logistics).toBe(rub(270)); // 100 + 50 + 120
    expect(t.ads).toBe(rub(330)); // 150 + 100 + 80
    expect(t.expenses).toBe(rub(1290));
    expect(t.profit).toBe(rub(1610)); // 6900 − 4000 − 1290
    expect(t.margin).toBeCloseTo(23.333, 2); // 1610 / 6900
    expect(t.qtySold).toBe(5);
  });

  it('по товарам, маркетплейсам и их сочетаниям', async () => {
    const ledger = await makeLedger();
    const rows = ledger.pnl(ALL);

    const cell = (product: string, mp: string) => rows.find((r) => r.product_name === product && r.marketplace === mp)!;
    expect([cell('Товар А', 'ozon').profit, cell('Товар А', 'ozon').margin_pct]).toEqual([rub(650), 21.67]); // 3000 − 1800 − 550
    expect([cell('Товар А', 'wb').profit, cell('Товар А', 'wb').margin_pct]).toEqual([rub(200), 13.33]); // 1500 − 1000 − 300
    expect([cell('Товар Б', 'ozon').profit, cell('Товар Б', 'ozon').margin_pct]).toEqual([rub(760), 31.67]); // 2400 − 1200 − 440

    const products = Object.fromEntries(groupRows(rows, 'product').map((g) => [g.name, g.totals]));
    expect(products['Товар А']).toMatchObject({ revenue: rub(4500), cogs: rub(2800), expenses: rub(850), profit: rub(850) });
    expect(products['Товар А'].margin).toBeCloseTo(18.889, 2);
    expect(products['Товар Б']).toMatchObject({ revenue: rub(2400), cogs: rub(1200), expenses: rub(440), profit: rub(760) });
    expect(products['Товар Б'].margin).toBeCloseTo(31.667, 2);

    const mps = Object.fromEntries(groupRows(rows, 'marketplace').map((g) => [g.marketplace, g.totals]));
    expect(mps.ozon).toMatchObject({ revenue: rub(5400), cogs: rub(3000), expenses: rub(990), profit: rub(1410) });
    expect(mps.ozon.margin).toBeCloseTo(26.111, 2);
    expect(mps.wb).toMatchObject({ revenue: rub(1500), cogs: rub(1000), expenses: rub(300), profit: rub(200) });
    expect(mps.wb.margin).toBeCloseTo(13.333, 2);
  });

  it('остатки и их стоимость сходятся с движением товара', async () => {
    const ledger = await makeLedger();
    const stock = summarizeStock(ledger.stock('2026-12-31'));
    expect(stock.value).toBe(rub(2800)); // А: 1 × 1000, Б: 3 × 600
    expect(stock.qty).toBe(4);
    expect(stock.byProduct.map((p) => [p.name, p.qty, p.value])).toEqual([
      ['Товар Б', 3, rub(1800)],
      ['Товар А', 1, rub(1000)],
    ]);
    // Закуплено 6800 = списано в продажи 4000 + осталось 2800
    const movement = ledger.movement(ALL);
    expect(movement.reduce((s, m) => s + m.purchased_value, 0)).toBe(rub(6800));
    expect(checkMovement(movement, stock)).toEqual({ ok: true, problems: [] });
  });

  it('фильтр по периоду: выручка и расходы по дате продажи, остатки на конец периода', async () => {
    const ledger = await makeLedger();

    const day5 = sumRows(ledger.pnl({ from: '2026-12-05', to: '2026-12-05' }));
    expect(day5).toMatchObject({ revenue: rub(3000), cogs: rub(1800), expenses: rub(550), profit: rub(650) });
    // На конец 05.12: А — 2 шт по 1000, Б — 5 шт по 600
    expect(summarizeStock(ledger.stock('2026-12-05')).value).toBe(rub(5000));

    const p = { from: '2026-12-06', to: '2026-12-07' };
    expect(sumRows(ledger.pnl(p))).toMatchObject({ revenue: rub(3900), cogs: rub(2200), expenses: rub(740), profit: rub(960) });
    const movement = ledger.movement(p);
    expect(movement.reduce((s, m) => s + m.opening_value, 0)).toBe(rub(5000));
    expect(movement.reduce((s, m) => s + m.closing_value, 0)).toBe(rub(2800));
    expect(checkMovement(movement, summarizeStock(ledger.stock(p.to))).ok).toBe(true);

    // До первой продажи выручки нет, но товар уже на складе
    expect(sumRows(ledger.pnl({ from: '2026-12-01', to: '2026-12-04' })).revenue).toBe(0);
    expect(summarizeStock(ledger.stock('2026-12-04')).value).toBe(rub(6800));
  });

  it('детализация показателя: из каких операций сложилась прибыль Товара А на Ozon', async () => {
    const ledger = await makeLedger();
    const f = { ...ALL, productId: 1, marketplace: 'ozon' as const };
    const sales = ledger.salesDetail(f);
    expect(sales.map((s) => [s.sale_date, s.qty, s.revenue, s.cogs, s.expenses])).toEqual([['2026-12-05', 2, rub(3000), rub(1800), rub(550)]]);
    expect(ledger.allocationsDetail(f).map((a) => [a.receipt_date, a.qty, a.cost])).toEqual([
      ['2026-12-01', 1, rub(800)],
      ['2026-12-03', 1, rub(1000)],
    ]);
    expect(ledger.expensesDetail(f).map((e) => [e.category, e.amount])).toEqual([
      ['commission', rub(300)],
      ['logistics', rub(100)],
      ['ads', rub(150)],
    ]);
  });
});
