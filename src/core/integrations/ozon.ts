import type { ExpenseCategory } from '../domain.ts';
import { rubToKop } from '../money.ts';
import type { MarketplaceFeed, NormalizedExpense, NormalizedSale } from './types.ts';

// Адаптер Ozon: отправления → продажи, финансовые операции → расходы.
// Формат ответа — упрощённая имитация (см. data/mock-api/ozon.json).

export interface OzonPayload {
  period?: { from: string; to: string };
  postings: {
    posting_number: string;
    status: string;
    delivered_date: string;
    products: { sku: number; offer_id: string; quantity: number; price: string }[];
  }[];
  transactions: {
    operation_id: number;
    operation_date: string;
    type: string;
    posting_number: string | null;
    sku: number | null;
    amount: number;
  }[];
}

const CATEGORY_BY_TYPE: Record<string, ExpenseCategory> = {
  sale_commission: 'commission',
  delivery: 'logistics',
  return_delivery: 'logistics',
  promotion: 'ads',
  storage: 'storage',
  penalty: 'penalty',
};

/** Строка отправления на продажу: один товар в отправлении = одна строка продажи. */
export const ozonSaleId = (postingNumber: string, sku: number | string) => `${postingNumber}:${sku}`;

export function parseOzon(payload: OzonPayload, label = 'Ozon: отправления и финансовые операции'): MarketplaceFeed {
  const sales: NormalizedSale[] = [];
  const skipped: MarketplaceFeed['skipped'] = [];

  for (const posting of payload.postings) {
    if (posting.status !== 'delivered') {
      skipped.push({ externalId: posting.posting_number, reason: `статус ${posting.status}` });
      continue;
    }
    for (const line of posting.products) {
      sales.push({
        externalId: ozonSaleId(posting.posting_number, line.sku),
        date: posting.delivered_date,
        offerExternalId: String(line.sku),
        qty: line.quantity,
        unitPrice: rubToKop(line.price),
        raw: { posting_number: posting.posting_number, status: posting.status, delivered_date: posting.delivered_date, ...line },
      });
    }
  }

  const expenses: NormalizedExpense[] = payload.transactions.map((t) => ({
    externalId: String(t.operation_id),
    date: t.operation_date,
    offerExternalId: t.sku === null ? null : String(t.sku),
    saleExternalId: t.posting_number && t.sku !== null ? ozonSaleId(t.posting_number, t.sku) : null,
    category: CATEGORY_BY_TYPE[t.type] ?? 'other',
    amount: -rubToKop(t.amount), // в отчёте Ozon удержание со знаком минус
    raw: t,
  }));

  return {
    marketplace: 'ozon',
    source: 'ozon_api',
    label,
    periodFrom: payload.period?.from ?? null,
    periodTo: payload.period?.to ?? null,
    sales,
    expenses,
    skipped,
  };
}
