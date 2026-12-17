// SQL-запросы из папки sql/ — для браузера и тестов (Vite подставляет текст файла).
import detailAllocations from '../../sql/detail_allocations.sql?raw';
import detailExpenses from '../../sql/detail_expenses.sql?raw';
import detailSales from '../../sql/detail_sales.sql?raw';
import pnl from '../../sql/report_pnl.sql?raw';
import movement from '../../sql/report_movement.sql?raw';
import stock from '../../sql/report_stock.sql?raw';
import schema from '../../sql/schema.sql?raw';
import type { SqlTexts } from './ledger.ts';

export const SQL_TEXTS: SqlTexts = { schema, pnl, stock, movement, detailSales, detailAllocations, detailExpenses };
