import { describe, expect, it } from 'vitest';
import { allocateFifo, cogsBySale } from '../src/core/fifo.ts';
import { rub } from './helpers.ts';

// Тестовые данные задания: поступления и продажи.
const receipts = [
  { id: 1, productId: 1, date: '2026-12-01', qty: 1, unitCost: rub(800) }, // Товар А
  { id: 2, productId: 1, date: '2026-12-03', qty: 3, unitCost: rub(1000) }, // Товар А
  { id: 3, productId: 2, date: '2026-12-04', qty: 5, unitCost: rub(600) }, // Товар Б
];
const sales = [
  { id: 1, productId: 1, date: '2026-12-05', qty: 2 }, // Ozon, Товар А
  { id: 2, productId: 1, date: '2026-12-06', qty: 1 }, // WB, Товар А
  { id: 3, productId: 2, date: '2026-12-07', qty: 2 }, // Ozon, Товар Б
];

describe('FIFO', () => {
  it('списывает продажи с самых старых партий (данные задания)', () => {
    const { allocations, shortages, remaining } = allocateFifo(receipts, sales);

    // 05.12 Ozon, А × 2: 1 шт из партии 01.12 по 800 + 1 шт из партии 03.12 по 1000
    expect(allocations.filter((a) => a.saleId === 1)).toEqual([
      { saleId: 1, receiptId: 1, qty: 1, unitCost: rub(800) },
      { saleId: 1, receiptId: 2, qty: 1, unitCost: rub(1000) },
    ]);
    // 06.12 WB, А × 1: из партии 03.12 по 1000
    expect(allocations.filter((a) => a.saleId === 2)).toEqual([{ saleId: 2, receiptId: 2, qty: 1, unitCost: rub(1000) }]);
    // 07.12 Ozon, Б × 2: из партии 04.12 по 600
    expect(allocations.filter((a) => a.saleId === 3)).toEqual([{ saleId: 3, receiptId: 3, qty: 2, unitCost: rub(600) }]);

    const cogs = cogsBySale(allocations);
    expect(cogs.get(1)).toBe(rub(1800));
    expect(cogs.get(2)).toBe(rub(1000));
    expect(cogs.get(3)).toBe(rub(1200));

    expect(shortages).toEqual([]);
    // Остатки: А — 1 шт из партии 03.12, Б — 3 шт из партии 04.12
    expect([...remaining.entries()].sort()).toEqual([
      [1, 0],
      [2, 1],
      [3, 3],
    ]);
  });

  it('не зависит от порядка входных записей и учитывает поступление в день продажи', () => {
    const shuffled = allocateFifo([...receipts].reverse(), [...sales].reverse());
    expect(cogsBySale(shuffled.allocations)).toEqual(cogsBySale(allocateFifo(receipts, sales).allocations));

    // Поступление и продажа в один день: товар, принятый в этот день, уже можно продать.
    const sameDay = allocateFifo(
      [{ id: 10, productId: 9, date: '2026-12-10', qty: 2, unitCost: rub(500) }],
      [{ id: 20, productId: 9, date: '2026-12-10', qty: 2 }],
    );
    expect(sameDay.shortages).toEqual([]);
    expect(cogsBySale(sameDay.allocations).get(20)).toBe(rub(1000));
  });

  it('фиксирует нехватку остатка вместо отрицательного склада', () => {
    const { allocations, shortages } = allocateFifo(
      [{ id: 1, productId: 1, date: '2026-12-01', qty: 1, unitCost: rub(800) }],
      [
        { id: 1, productId: 1, date: '2026-11-30', qty: 1 }, // продажа раньше любого поступления
        { id: 2, productId: 1, date: '2026-12-02', qty: 3 }, // продаём 3, а есть 1
      ],
    );
    expect(shortages).toEqual([
      { saleId: 1, productId: 1, date: '2026-11-30', qty: 1 },
      { saleId: 2, productId: 1, date: '2026-12-02', qty: 2 },
    ]);
    expect(allocations).toEqual([{ saleId: 2, receiptId: 1, qty: 1, unitCost: rub(800) }]);
  });
});
