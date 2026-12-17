// Полный набор данных для экрана за период: одна функция, которую вызывают и интерфейс, и консольный отчёт.

import type { Period } from './domain.ts';
import type { Ledger, MovementRow, PnlRow, ShortageRow } from './ledger.ts';
import {
  buildInsights,
  checkMovement,
  groupRows,
  sumRows,
  summarizeStock,
  type Group,
  type Insight,
  type StockSummary,
  type Totals,
} from './summary.ts';

export interface Report {
  period: Period;
  rows: PnlRow[];
  totals: Totals;
  byProduct: Group[];
  byMarketplace: Group[];
  stock: StockSummary;
  movement: MovementRow[];
  movementCheck: { ok: boolean; problems: string[] };
  insights: Insight[];
  shortages: ShortageRow[];
  salesWithoutCommission: ReturnType<Ledger['salesWithoutCommission']>;
  unmapped: ReturnType<Ledger['unmappedRecords']>;
}

export function buildReport(ledger: Ledger, period: Period): Report {
  const rows = ledger.pnl(period);
  const stock = summarizeStock(ledger.stock(period.to));
  const movement = ledger.movement(period);
  const shortages = ledger.shortages();
  return {
    period,
    rows,
    totals: sumRows(rows),
    byProduct: groupRows(rows, 'product'),
    byMarketplace: groupRows(rows, 'marketplace'),
    stock,
    movement,
    movementCheck: checkMovement(movement, stock),
    insights: buildInsights(period, rows, stock, shortages),
    shortages,
    salesWithoutCommission: ledger.salesWithoutCommission(),
    unmapped: ledger.unmappedRecords(),
  };
}
