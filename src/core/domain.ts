// Общие типы и справочники предметной области.

export type Marketplace = 'ozon' | 'wb';
export type ExpenseCategory = 'commission' | 'logistics' | 'ads' | 'storage' | 'penalty' | 'other';
export type Source = 'seed' | 'manual' | 'ozon_api' | 'wb_api';

export const MARKETPLACES: { code: Marketplace; name: string }[] = [
  { code: 'ozon', name: 'Ozon' },
  { code: 'wb', name: 'Wildberries' },
];

export const EXPENSE_CATEGORIES: { code: ExpenseCategory; name: string }[] = [
  { code: 'commission', name: 'Комиссия' },
  { code: 'logistics', name: 'Логистика' },
  { code: 'ads', name: 'Реклама' },
  { code: 'storage', name: 'Хранение' },
  { code: 'penalty', name: 'Штрафы' },
  { code: 'other', name: 'Прочее' },
];

export const MAIN_EXPENSE_CATEGORIES: ExpenseCategory[] = ['commission', 'logistics', 'ads'];

export const SOURCE_LABELS: Record<Source, string> = {
  seed: 'Тестовые данные',
  manual: 'Добавлено вручную',
  ozon_api: 'Ozon API (имитация)',
  wb_api: 'WB API (имитация)',
};

export function marketplaceName(code: string | null): string {
  return MARKETPLACES.find((m) => m.code === code)?.name ?? 'Без площадки';
}

export function categoryName(code: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.code === code)?.name ?? code;
}

/** Период отчёта, даты включительно, формат YYYY-MM-DD. */
export interface Period {
  from: string;
  to: string;
}
