import type { ExpenseCategory } from '../domain.ts';
import { rubToKop } from '../money.ts';
import type { MarketplaceFeed, NormalizedExpense, NormalizedSale } from './types.ts';

// Адаптер Wildberries: строки продаж → продажи, удержания → расходы.
// Формат ответа — упрощённая имитация (см. data/mock-api/wb.json).

export interface WbPayload {
  period?: { from: string; to: string };
  sales: {
    srid: string;
    sale_dt: string;
    nm_id: number;
    sa_name: string;
    doc_type_name: string;
    quantity: number;
    retail_price_withdisc_rub: number;
  }[];
  deductions: {
    rrd_id: number;
    srid: string | null;
    date: string;
    nm_id: number | null;
    kind: string;
    amount: number;
  }[];
}

const CATEGORY_BY_KIND: Record<string, ExpenseCategory> = {
  commission: 'commission',
  logistics: 'logistics',
  advertising: 'ads',
  storage: 'storage',
  penalty: 'penalty',
};

export function parseWb(payload: WbPayload, label = 'WB: отчёт о продажах и удержаниях'): MarketplaceFeed {
  const sales: NormalizedSale[] = [];
  const skipped: MarketplaceFeed['skipped'] = [];

  for (const row of payload.sales) {
    if (row.doc_type_name !== 'Продажа') {
      // Возвраты заложены в схему (sale_returns), но в расчёт прототипа пока не входят.
      skipped.push({ externalId: row.srid, reason: `тип документа «${row.doc_type_name}»` });
      continue;
    }
    sales.push({
      externalId: row.srid,
      date: row.sale_dt,
      offerExternalId: String(row.nm_id),
      qty: row.quantity,
      unitPrice: rubToKop(row.retail_price_withdisc_rub),
      raw: row,
    });
  }

  const expenses: NormalizedExpense[] = payload.deductions.map((d) => ({
    externalId: String(d.rrd_id),
    date: d.date,
    offerExternalId: d.nm_id === null ? null : String(d.nm_id),
    saleExternalId: d.srid,
    category: CATEGORY_BY_KIND[d.kind] ?? 'other',
    amount: rubToKop(d.amount), // в отчёте WB удержание — положительная сумма
    raw: d,
  }));

  return {
    marketplace: 'wb',
    source: 'wb_api',
    label,
    periodFrom: payload.period?.from ?? null,
    periodTo: payload.period?.to ?? null,
    sales,
    expenses,
    skipped,
  };
}
