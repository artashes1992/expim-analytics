// Расчёт себестоимости продаж методом FIFO.
// Чистая функция без обращения к БД: на вход — партии (поступления) и продажи, на выход — списания.
//
// Правила:
//   * каждый товар считается отдельно;
//   * события идут по дате; в один день поступление обрабатывается раньше продажи
//     (товар, принятый утром, можно продать в тот же день); при равных датах — по id;
//   * продажа списывается с самой старой партии, у которой есть остаток;
//   * если остатка не хватает, недостающее количество попадает в shortages: себестоимость
//     такой продажи неполная, и интерфейс об этом предупреждает.
// Расчёт «причинный»: продажа берёт только партии с датой не позже своей. Поэтому остаток
// на любую дату = поступило до неё − списано продажами до неё.

export interface FifoReceipt {
  id: number;
  productId: number;
  date: string; // YYYY-MM-DD
  qty: number;
  unitCost: number; // копейки
}

export interface FifoSale {
  id: number;
  productId: number;
  date: string;
  qty: number;
}

export interface FifoAllocation {
  saleId: number;
  receiptId: number;
  qty: number;
  unitCost: number;
}

export interface FifoShortage {
  saleId: number;
  productId: number;
  date: string;
  qty: number;
}

export interface FifoResult {
  allocations: FifoAllocation[];
  shortages: FifoShortage[];
  /** Остаток каждой партии после всех продаж: receiptId → количество. */
  remaining: Map<number, number>;
}

type Event = { type: 'receipt'; date: string; id: number; r: FifoReceipt } | { type: 'sale'; date: string; id: number; s: FifoSale };

function compareEvents(a: Event, b: Event): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.type !== b.type) return a.type === 'receipt' ? -1 : 1;
  return a.id - b.id;
}

export function allocateFifo(receipts: readonly FifoReceipt[], sales: readonly FifoSale[]): FifoResult {
  for (const r of receipts) {
    if (!Number.isInteger(r.qty) || r.qty <= 0) throw new Error(`Поступление ${r.id}: количество должно быть целым и больше нуля`);
  }
  for (const s of sales) {
    if (!Number.isInteger(s.qty) || s.qty <= 0) throw new Error(`Продажа ${s.id}: количество должно быть целым и больше нуля`);
  }

  const byProduct = new Map<number, Event[]>();
  const push = (productId: number, e: Event) => {
    const list = byProduct.get(productId);
    if (list) list.push(e);
    else byProduct.set(productId, [e]);
  };
  for (const r of receipts) push(r.productId, { type: 'receipt', date: r.date, id: r.id, r });
  for (const s of sales) push(s.productId, { type: 'sale', date: s.date, id: s.id, s });

  const allocations: FifoAllocation[] = [];
  const shortages: FifoShortage[] = [];
  const remaining = new Map<number, number>();

  for (const events of byProduct.values()) {
    events.sort(compareEvents);
    // Очередь партий с остатком, в порядке поступления.
    const queue: { receipt: FifoReceipt; left: number }[] = [];
    let head = 0;

    for (const e of events) {
      if (e.type === 'receipt') {
        queue.push({ receipt: e.r, left: e.r.qty });
        continue;
      }
      let need = e.s.qty;
      while (need > 0 && head < queue.length) {
        const lot = queue[head];
        const take = Math.min(need, lot.left);
        allocations.push({ saleId: e.s.id, receiptId: lot.receipt.id, qty: take, unitCost: lot.receipt.unitCost });
        lot.left -= take;
        need -= take;
        if (lot.left === 0) head++;
      }
      if (need > 0) shortages.push({ saleId: e.s.id, productId: e.s.productId, date: e.s.date, qty: need });
    }

    for (const lot of queue) remaining.set(lot.receipt.id, lot.left);
  }

  return { allocations, shortages, remaining };
}

/** Себестоимость каждой продажи: saleId → копейки. */
export function cogsBySale(allocations: readonly FifoAllocation[]): Map<number, number> {
  const result = new Map<number, number>();
  for (const a of allocations) result.set(a.saleId, (result.get(a.saleId) ?? 0) + a.qty * a.unitCost);
  return result;
}
