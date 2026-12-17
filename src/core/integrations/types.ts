import type { ExpenseCategory, Marketplace, Source } from '../domain.ts';

// Единый формат, в который адаптеры приводят ответы API разных маркетплейсов.
// Дальше загрузчик работает только с ним и не знает, откуда пришли данные.

export interface NormalizedSale {
  externalId: string; // уникален в пределах маркетплейса
  date: string;
  offerExternalId: string; // id товара на площадке → products через marketplace_offers
  qty: number;
  unitPrice: number; // копейки
  raw: unknown;
}

export interface NormalizedExpense {
  externalId: string;
  date: string;
  offerExternalId: string | null;
  saleExternalId: string | null; // к какой продаже относится расход
  category: ExpenseCategory;
  amount: number; // копейки, расход — положительное число
  raw: unknown;
}

export interface MarketplaceFeed {
  marketplace: Marketplace;
  source: Extract<Source, 'ozon_api' | 'wb_api'>;
  label: string;
  periodFrom: string | null;
  periodTo: string | null;
  sales: NormalizedSale[];
  expenses: NormalizedExpense[];
  /** Записи, которые адаптер сознательно пропустил (отмены, возвраты), с причиной. */
  skipped: { externalId: string; reason: string }[];
}
