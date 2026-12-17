// Проверка и создание операций, которые пользователь добавляет вручную.

import type { ExpenseCategory, Marketplace } from './domain.ts';
import type { Ledger, LedgerEvent } from './ledger.ts';
import { formatDate, rubToKop } from './money.ts';

export interface ReceiptForm {
  date: string;
  productId: number | 'new';
  newProductName?: string;
  qty: string;
  unitCost: string; // рубли
}

export interface SaleForm {
  date: string;
  marketplace: Marketplace;
  productId: number;
  qty: string;
  unitPrice: string; // рубли
  commission: string;
  logistics: string;
  ads: string;
}

export type FormErrors = Partial<Record<string, string>>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkDate(date: string, errors: FormErrors): void {
  if (!ISO_DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    errors.date = 'Укажите дату';
  }
}

function parseQty(value: string, errors: FormErrors): number {
  const n = Number(value.trim());
  if (!value.trim() || !Number.isInteger(n) || n <= 0) {
    errors.qty = 'Целое число больше нуля';
    return 0;
  }
  if (n > 1_000_000) {
    errors.qty = 'Слишком большое количество';
    return 0;
  }
  return n;
}

function parseMoney(value: string, field: string, errors: FormErrors, required: boolean): number {
  const trimmed = value.replace(/\s/g, '').replace(',', '.');
  if (!trimmed) {
    if (required) errors[field] = 'Укажите сумму';
    return 0;
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0 || !/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    errors[field] = 'Сумма в рублях, не меньше 0, до копеек';
    return 0;
  }
  return rubToKop(n);
}

export function newEventId(): string {
  return `M-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
}

/** Поступление: 1 событие, или 2, если заводится новый товар. */
export function buildReceiptEvents(
  ledger: Ledger,
  form: ReceiptForm,
  id = newEventId(),
): { events: LedgerEvent[]; errors: FormErrors } {
  const errors: FormErrors = {};
  checkDate(form.date, errors);
  const qty = parseQty(form.qty, errors);
  const unitCost = parseMoney(form.unitCost, 'unitCost', errors, true);
  const events: LedgerEvent[] = [];
  let productId: number;

  if (form.productId === 'new') {
    const name = (form.newProductName ?? '').trim();
    if (!name) errors.newProductName = 'Введите название товара';
    else if (ledger.products().some((p) => p.name.toLowerCase() === name.toLowerCase())) errors.newProductName = 'Такой товар уже есть, выберите его в списке';
    productId = Math.max(0, ...ledger.products().map((p) => p.id)) + 1;
    if (!errors.newProductName) events.push({ kind: 'product', id: `${id}-P`, sku: `NEW-${id}`, name });
  } else {
    productId = form.productId;
    if (!ledger.products().some((p) => p.id === productId)) errors.productId = 'Выберите товар';
  }

  if (Object.keys(errors).length) return { events: [], errors };
  events.push({ kind: 'receipt', id, date: form.date, productId, qty, unitCost });
  return { events, errors };
}

/** Продажа с расходами маркетплейса. Проверяет, что товара хватает на дату продажи. */
export function buildSaleEvent(ledger: Ledger, form: SaleForm, id = newEventId()): { events: LedgerEvent[]; errors: FormErrors } {
  const errors: FormErrors = {};
  checkDate(form.date, errors);
  const qty = parseQty(form.qty, errors);
  const unitPrice = parseMoney(form.unitPrice, 'unitPrice', errors, true);
  const expenses: { category: ExpenseCategory; amount: number }[] = [
    { category: 'commission', amount: parseMoney(form.commission, 'commission', errors, false) },
    { category: 'logistics', amount: parseMoney(form.logistics, 'logistics', errors, false) },
    { category: 'ads', amount: parseMoney(form.ads, 'ads', errors, false) },
  ];
  const product = ledger.products().find((p) => p.id === form.productId);
  if (!product) errors.productId = 'Выберите товар';
  if (form.marketplace !== 'ozon' && form.marketplace !== 'wb') errors.marketplace = 'Выберите площадку';

  if (!errors.date && !errors.qty && product) {
    const available = ledger.availableToSell(product.id, form.date);
    if (qty > available) {
      errors.qty =
        available === 0
          ? `Нет остатка «${product.name}» на ${formatDate(form.date)} с учётом уже учтённых продаж. Сначала добавьте поступление.`
          : `На ${formatDate(form.date)} можно продать не больше ${available} шт. «${product.name}» с учётом уже учтённых продаж.`;
    }
  }

  if (Object.keys(errors).length) return { events: [], errors };
  return {
    events: [{ kind: 'sale', id, date: form.date, marketplace: form.marketplace, productId: form.productId, qty, unitPrice, expenses }],
    errors,
  };
}
