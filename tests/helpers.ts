import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { Ledger, type LedgerEvent } from '../src/core/ledger.ts';
import { SEED } from '../src/core/seed.ts';
import { SQL_TEXTS } from '../src/core/sqlFiles.ts';

let sqlPromise: Promise<SqlJsStatic> | null = null;

/** Учётная база на тестовых данных задания плюс дополнительные события. */
export async function makeLedger(events: LedgerEvent[] = []): Promise<Ledger> {
  sqlPromise ??= initSqlJs();
  return new Ledger(await sqlPromise, SQL_TEXTS, SEED, events);
}

export const ALL = { from: '2026-12-01', to: '2026-12-31' };

/** Рубли → копейки, чтобы ожидаемые значения в тестах читались как в задании. */
export const rub = (n: number) => Math.round(n * 100);
