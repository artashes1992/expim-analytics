// Состояние прототипа: журнал событий пользователя в localStorage + собранная по нему учётная база.

import initSqlJs, { type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Ledger, type LedgerEvent } from '../core/ledger.ts';
import { SEED } from '../core/seed.ts';
import { SQL_TEXTS } from '../core/sqlFiles.ts';

const STORAGE_KEY = 'expim-analytics:events:v1';

function loadEvents(): LedgerEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveEvents(events: LedgerEvent[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  } catch {
    // приватный режим браузера: работаем без сохранения
  }
}

export interface LedgerState {
  ledger: Ledger | null;
  events: LedgerEvent[];
  error: string | null;
  /** Добавить события; при ошибке сборки базы журнал не меняется. */
  addEvents: (events: LedgerEvent[]) => Ledger | null;
  /** Удалить события по id (отмена операции, удаление ручной продажи или поступления). */
  removeEvents: (ids: string[]) => Ledger | null;
  reset: () => void;
}

let sqlPromise: Promise<SqlJsStatic> | null = null;

export function useLedger(): LedgerState {
  const [SQL, setSQL] = useState<SqlJsStatic | null>(null);
  const [events, setEvents] = useState<LedgerEvent[]>(loadEvents);
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Ledger | null>(null);

  // Новую базу показываем сразу, старую закрываем чуть позже, когда интерфейс уже перерисован.
  const swap = useCallback((next: Ledger | null) => {
    const prev = current.current;
    current.current = next;
    setLedger(next);
    if (prev && prev !== next) setTimeout(() => prev.close(), 1000);
  }, []);

  useEffect(() => {
    sqlPromise ??= initSqlJs({ locateFile: () => wasmUrl });
    sqlPromise.then(setSQL, (e: unknown) => setError(`Не удалось загрузить SQLite: ${String(e)}`));
  }, []);

  const build = useCallback(
    (list: LedgerEvent[]): Ledger | null => {
      if (!SQL) return null;
      try {
        return new Ledger(SQL, SQL_TEXTS, SEED, list);
      } catch (e) {
        setError(`Ошибка расчёта: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
    },
    [SQL],
  );

  useEffect(() => {
    if (!SQL) return;
    let next = build(events);
    if (!next && events.length) {
      // Журнал из старой версии или повреждён: начинаем с тестовых данных.
      saveEvents([]);
      setEvents([]);
      next = build([]);
    }
    swap(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [SQL]);

  const commit = useCallback(
    (list: LedgerEvent[]): Ledger | null => {
      const next = build(list);
      if (!next) return null;
      saveEvents(list);
      setEvents(list);
      swap(next);
      setError(null);
      return next;
    },
    [build, swap],
  );

  return {
    ledger,
    events,
    error,
    addEvents: (added) => commit([...events, ...added]),
    removeEvents: (ids) => commit(events.filter((e) => !ids.includes(e.id))),
    reset: () => commit([]),
  };
}
