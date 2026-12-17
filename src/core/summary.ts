// Сводные показатели и «утренняя сводка» по строкам отчёта report_pnl.sql.
// Чистые функции: на вход строки SQL-отчёта, на выход — итоги, группировки и выводы текстом.

import { categoryName, marketplaceName, type ExpenseCategory, type Period } from './domain.ts';
import type { MovementRow, PnlRow, ShortageRow, StockLot } from './ledger.ts';
import { formatDate, formatPct, formatQty, formatRub, share } from './money.ts';

export interface Totals {
  orders: number;
  qtySold: number;
  revenue: number;
  cogs: number;
  commission: number;
  logistics: number;
  ads: number;
  other: number;
  expenses: number;
  profit: number;
  /** Прибыль / выручка, %; null при нулевой выручке. */
  margin: number | null;
}

export function sumRows(rows: readonly PnlRow[]): Totals {
  const t = { orders: 0, qtySold: 0, revenue: 0, cogs: 0, commission: 0, logistics: 0, ads: 0, other: 0, expenses: 0, profit: 0 };
  for (const r of rows) {
    t.orders += r.orders;
    t.qtySold += r.qty_sold;
    t.revenue += r.revenue;
    t.cogs += r.cogs;
    t.commission += r.commission;
    t.logistics += r.logistics;
    t.ads += r.ads;
    t.other += r.other;
    t.expenses += r.expenses;
    t.profit += r.profit;
  }
  return { ...t, margin: share(t.profit, t.revenue) };
}

export interface Group {
  key: string;
  name: string;
  productId: number | null;
  marketplace: string | null;
  totals: Totals;
  rows: PnlRow[];
}

export function groupRows(rows: readonly PnlRow[], by: 'product' | 'marketplace'): Group[] {
  const map = new Map<string, PnlRow[]>();
  for (const r of rows) {
    const key = by === 'product' ? String(r.product_id) : String(r.marketplace);
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return [...map.entries()]
    .map(([key, list]) => ({
      key,
      name: by === 'product' ? list[0].product_name : marketplaceName(list[0].marketplace),
      productId: by === 'product' ? list[0].product_id : null,
      marketplace: by === 'marketplace' ? list[0].marketplace : null,
      totals: sumRows(list),
      rows: list,
    }))
    .sort((a, b) => b.totals.profit - a.totals.profit || a.name.localeCompare(b.name, 'ru'));
}

export interface StockSummary {
  qty: number;
  value: number;
  byProduct: { productId: number; name: string; qty: number; value: number; lots: StockLot[] }[];
}

export function summarizeStock(lots: readonly StockLot[]): StockSummary {
  const by = new Map<number, StockSummary['byProduct'][number]>();
  for (const l of lots) {
    let p = by.get(l.product_id);
    if (!p) {
      p = { productId: l.product_id, name: l.product_name, qty: 0, value: 0, lots: [] };
      by.set(l.product_id, p);
    }
    p.qty += l.qty_left;
    p.value += l.value_left;
    p.lots.push(l);
  }
  const byProduct = [...by.values()].sort((a, b) => b.value - a.value);
  return { qty: byProduct.reduce((s, p) => s + p.qty, 0), value: byProduct.reduce((s, p) => s + p.value, 0), byProduct };
}

/** Расходы в разрезе «статья × площадка», по убыванию. */
export function expenseBreakdown(rows: readonly PnlRow[]): { category: ExpenseCategory; marketplace: string | null; amount: number; revenue: number }[] {
  const cats: ExpenseCategory[] = ['commission', 'logistics', 'ads'];
  const out: { category: ExpenseCategory; marketplace: string | null; amount: number; revenue: number }[] = [];
  for (const g of groupRows(rows, 'marketplace')) {
    for (const c of cats) {
      const amount = g.totals[c as 'commission' | 'logistics' | 'ads'];
      if (amount) out.push({ category: c, marketplace: g.marketplace, amount, revenue: g.totals.revenue });
    }
    if (g.totals.other) out.push({ category: 'other', marketplace: g.marketplace, amount: g.totals.other, revenue: g.totals.revenue });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export interface Insight {
  tone: 'good' | 'bad' | 'neutral' | 'warn';
  text: string;
}

/** Утренняя сводка: 4–6 фраз, которые отвечают на вопросы собственника. */
export function buildInsights(period: Period, rows: readonly PnlRow[], stock: StockSummary, shortages: readonly ShortageRow[]): Insight[] {
  const out: Insight[] = [];
  const t = sumRows(rows);
  const range = period.from === period.to ? formatDate(period.from) : `${formatDate(period.from)} – ${formatDate(period.to)}`;

  if (t.revenue === 0 && t.expenses === 0) {
    out.push({ tone: 'neutral', text: `За ${range} продаж нет.` });
  } else {
    out.push({
      tone: t.profit >= 0 ? 'good' : 'bad',
      text: `За ${range} прибыль ${formatRub(t.profit)} с выручки ${formatRub(t.revenue)}, маржинальность ${formatPct(t.margin)}.`,
    });

    const products = groupRows(rows, 'product').filter((g) => g.totals.revenue > 0);
    if (products.length) {
      const best = products[0];
      let text = `Больше всего прибыли принёс ${best.name}: ${formatRub(best.totals.profit)} (маржа ${formatPct(best.totals.margin)}).`;
      const byMargin = [...products].sort((a, b) => (b.totals.margin ?? -Infinity) - (a.totals.margin ?? -Infinity))[0];
      if (byMargin.key !== best.key) text += ` Самая высокая маржа — ${byMargin.name}: ${formatPct(byMargin.totals.margin)}.`;
      out.push({ tone: 'good', text });
      const losers = products.filter((g) => g.totals.profit < 0);
      if (losers.length) {
        out.push({ tone: 'bad', text: `В убытке: ${losers.map((g) => `${g.name} (${formatRub(g.totals.profit)})`).join(', ')}.` });
      }
    }

    const mps = groupRows(rows, 'marketplace').filter((g) => g.totals.revenue > 0);
    if (mps.length > 1) {
      out.push({
        tone: 'neutral',
        text: `По площадкам: ${mps.map((g) => `${g.name} — ${formatRub(g.totals.profit)} прибыли, маржа ${formatPct(g.totals.margin)}`).join('; ')}.`,
      });
    }

    const top = expenseBreakdown(rows)[0];
    if (top) {
      out.push({
        tone: 'warn',
        text: `Крупнейшая статья расходов — ${categoryName(top.category).toLowerCase()} ${marketplaceName(top.marketplace)}: ${formatRub(top.amount)}, это ${formatPct(share(top.amount, top.revenue))} выручки площадки. Все расходы маркетплейсов — ${formatRub(t.expenses)} (${formatPct(share(t.expenses, t.revenue))} выручки).`,
      });
    }
  }

  if (stock.qty > 0) {
    const biggest = stock.byProduct[0];
    out.push({
      tone: 'neutral',
      text: `В товарных остатках на ${formatDate(period.to)} — ${formatRub(stock.value)} (${formatQty(stock.qty)}); больше всего денег заморожено в позиции «${biggest.name}»: ${formatRub(biggest.value)}.`,
    });
  } else {
    out.push({ tone: 'neutral', text: `Товарных остатков на ${formatDate(period.to)} нет.` });
  }

  if (shortages.length) {
    out.push({
      tone: 'bad',
      text: `Внимание: продаж без поступлений — ${shortages.length}, их себестоимость неполная. Проверьте вкладку «Контроль данных».`,
    });
  }
  return out;
}

/** Сверка движения товара: начало + закупки − списание = конец, и конец совпадает с отчётом об остатках. */
export function checkMovement(movement: readonly MovementRow[], stock: StockSummary): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  for (const m of movement) {
    if (m.opening_value + m.purchased_value - m.sold_cost !== m.closing_value) problems.push(`${m.product_name}: движение не сходится`);
    const s = stock.byProduct.find((p) => p.productId === m.product_id);
    if ((s?.value ?? 0) !== m.closing_value || (s?.qty ?? 0) !== m.closing_qty) problems.push(`${m.product_name}: остаток по партиям не равен остатку по движению`);
  }
  return { ok: problems.length === 0, problems };
}
