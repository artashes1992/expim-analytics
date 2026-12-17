import { useCallback, useMemo, useState } from 'react';
import type { Period } from '../core/domain.ts';
import { FEED_LABELS, type FeedKey, type Ledger, type LedgerEvent } from '../core/ledger.ts';
import { formatDate, formatRub, formatRubSigned } from '../core/money.ts';
import { newEventId } from '../core/operations.ts';
import { buildReport, type Report } from '../core/report.ts';
import { AddOperation } from './components/AddOperation.tsx';
import { Drill } from './components/Drill.tsx';
import { Journal, controlIssues, type JournalTab } from './components/Journal.tsx';
import { Marketplaces } from './components/Marketplaces.tsx';
import { Methodology } from './components/Methodology.tsx';
import { PeriodPicker, resolvePeriod, type PeriodMode } from './components/PeriodPicker.tsx';
import { Products } from './components/Products.tsx';
import { Stock } from './components/Stock.tsx';
import { Insights, KpiCards, RevenueStructure, type Snapshot } from './components/Summary.tsx';
import { useLedger } from './store.ts';
import { Section, type DrillSpec } from './ui.tsx';

const REPO_URL = 'https://github.com/artashes1992/expim-analytics';

interface Toast {
  text: string;
  detail?: string;
  undo?: string[];
}

function nowStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function eventDate(events: LedgerEvent[]): string | null {
  for (const e of events) if (e.kind === 'sale' || e.kind === 'receipt') return e.date;
  return null;
}

function snapshotOf(report: Report, label: string): Snapshot {
  return { label, totals: report.totals, stockValue: report.stock.value };
}

function ChangeLine({ before, report }: { before: Snapshot; report: Report }) {
  const items: [string, number, number][] = [
    ['Прибыль', before.totals.profit, report.totals.profit],
    ['Выручка', before.totals.revenue, report.totals.revenue],
    ['Себестоимость', before.totals.cogs, report.totals.cogs],
    ['Расходы МП', before.totals.expenses, report.totals.expenses],
    ['Остатки', before.stockValue, report.stock.value],
  ];
  const changed = items.filter(([, a, b]) => a !== b);
  if (!changed.length) return <span className="muted">Показатели за выбранный период не изменились.</span>;
  return (
    <span className="toast__changes">
      {changed.map(([name, a, b]) => (
        <span key={name}>
          {name}: {formatRub(a)} → <b>{formatRub(b)}</b> <span className={b - a > 0 === (name !== 'Себестоимость' && name !== 'Расходы МП') ? 'good' : 'bad'}>({formatRubSigned(b - a)})</span>
        </span>
      ))}
    </span>
  );
}

function Dashboard({ ledger, state }: { ledger: Ledger; state: ReturnType<typeof useLedger> }) {
  const [mode, setMode] = useState<PeriodMode>('all');
  const [custom, setCustom] = useState<Period>(() => ledger.dateRange());
  const [drill, setDrill] = useState<DrillSpec | null>(null);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<JournalTab>('sales');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const dataRange = ledger.dateRange();
  const period = resolvePeriod(mode, custom, dataRange);
  const report = useMemo(() => buildReport(ledger, period), [ledger, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = controlIssues(report);

  const closeDrill = useCallback(() => setDrill(null), []);
  const closeAdd = useCallback(() => setAdding(false), []);

  const changePeriod = (m: PeriodMode, c?: Period) => {
    setMode(m);
    if (c) setCustom(c);
    setSnapshot(null);
    setToast(null);
  };

  /** Применить изменение журнала и показать «было → стало». */
  const apply = (fn: () => Ledger | null, toastFor: (next: Ledger) => Toast, date: string | null): boolean => {
    const before = snapshotOf(report, 'до изменения');
    const next = fn();
    if (!next) return false;
    if (mode === 'custom' && date && (date < period.from || date > period.to)) setMode('all');
    setSnapshot(before);
    setToast(toastFor(next));
    return true;
  };

  const onAdd = (events: LedgerEvent[], summary: string): boolean => {
    const ok = apply(
      () => state.addEvents(events),
      () => ({ text: `Добавлено: ${summary}`, undo: events.map((e) => e.id) }),
      eventDate(events),
    );
    if (ok) setAdding(false);
    return ok;
  };

  const onDelete = (eventId: string) => {
    const ev = state.events.find((e) => e.id === eventId);
    apply(
      () => state.removeEvents([eventId]),
      () => ({ text: ev?.kind === 'receipt' ? 'Поступление удалено' : 'Продажа удалена' }),
      null,
    );
  };

  const onImport = (feed: FeedKey) => {
    apply(
      () => state.addEvents([{ kind: 'import', id: newEventId(), feed, at: nowStamp() }]),
      (next) => {
        const b = next.batches().at(-1)!;
        const parts = [`получено ${b.rows_received}`, `новых ${b.rows_inserted}`, `изменено ${b.rows_updated}`, `без изменений ${b.rows_unchanged}`];
        return {
          text: `Загрузка «${FEED_LABELS[feed]}»: ${parts.join(', ')}`,
          detail: b.rows_updated ? 'Изменения задним числом записаны в журнал, отчёт пересчитан.' : 'Дублей нет: повторная загрузка не меняет данные.',
        };
      },
      null,
    );
  };

  const undo = (ids: string[]) => {
    state.removeEvents(ids);
    setSnapshot(null);
    setToast(null);
  };

  const dismiss = () => {
    setToast(null);
    setSnapshot(null);
  };

  const reset = () => {
    if (!window.confirm('Удалить все добавленные операции и загрузки и вернуться к исходным тестовым данным?')) return;
    state.reset();
    setMode('all');
    setSnapshot(null);
    setToast(null);
  };

  const nav: [string, string][] = [
    ['summary', 'Сводка'],
    ['products', 'Товары'],
    ['marketplaces', 'Площадки'],
    ['stock', 'Остатки'],
    ['journal', 'Операции'],
    ['method', 'Как считается'],
  ];

  return (
    <>
      <header className="topbar">
        <div className="topbar__inner">
          <div className="brand">
            <span className="brand__mark">Э</span>
            <div>
              <div className="brand__name">Управленческая аналитика</div>
              <div className="brand__sub">Прототип · тестовые данные Ozon и WB</div>
            </div>
          </div>
          <PeriodPicker mode={mode} period={period} dataRange={dataRange} onChange={changePeriod} />
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            + Операция
          </button>
        </div>
        <nav className="subnav" aria-label="Разделы">
          {nav.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
              {id === 'journal' && issues > 0 && <span className="badge badge--alert">{issues}</span>}
            </a>
          ))}
        </nav>
      </header>

      <main className="page">
        {toast && (
          <div className="toast" role="status">
            <div className="toast__body">
              <b>{toast.text}</b>
              {snapshot && <ChangeLine before={snapshot} report={report} />}
              {toast.detail && <span className="muted">{toast.detail}</span>}
            </div>
            <div className="toast__actions">
              {toast.undo && (
                <button type="button" className="btn btn--small" onClick={() => undo(toast.undo!)}>
                  Отменить
                </button>
              )}
              <button type="button" className="icon-btn" onClick={dismiss} aria-label="Скрыть">
                ✕
              </button>
            </div>
          </div>
        )}

        <Section
          id="summary"
          title={`Сводка за ${period.from === period.to ? formatDate(period.from) : `${formatDate(period.from)} – ${formatDate(period.to)}`}`}
          hint="Нажмите на любую сумму, чтобы увидеть, из каких операций она сложилась."
        >
          <KpiCards report={report} snapshot={snapshot} onDrill={setDrill} />
          <div className="grid-2 grid-2--summary">
            <Insights report={report} />
            <RevenueStructure report={report} onDrill={setDrill} />
          </div>
        </Section>

        <Section id="products" title="Прибыльность товаров" hint="Строку товара можно раскрыть, чтобы увидеть прибыль на каждой площадке.">
          <Products report={report} onDrill={setDrill} />
        </Section>

        <Section id="marketplaces" title="Площадки" hint="Самая крупная статья расходов подсвечена. Ниже суммы — доля от выручки площадки.">
          <Marketplaces report={report} onDrill={setDrill} />
        </Section>

        <Section id="stock" title="Остатки и движение товара">
          <Stock report={report} onDrill={setDrill} />
        </Section>

        <Section
          id="journal"
          title="Операции"
          hint="Продажи, поступления и расходы за период, загрузки из API и проверки качества данных."
          actions={
            <button type="button" className="btn" onClick={() => setAdding(true)}>
              + Добавить продажу или поступление
            </button>
          }
        >
          <Journal ledger={ledger} report={report} tab={tab} onTab={setTab} onDrill={setDrill} onDelete={onDelete} onImport={onImport} />
        </Section>

        <Section id="method" title="Как считается">
          <Methodology report={report} />
        </Section>

        <footer className="footer">
          <span>
            Добавленные операции хранятся в этом браузере (localStorage).{' '}
            {state.events.length > 0 && <>Сейчас добавлено: {state.events.filter((e) => e.kind !== 'product').length}. </>}
          </span>
          <button type="button" className="btn btn--ghost btn--small" onClick={reset} disabled={state.events.length === 0}>
            Сбросить к тестовым данным
          </button>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            Исходный код и документация
          </a>
        </footer>
      </main>

      {drill && <Drill ledger={ledger} report={report} spec={drill} onClose={closeDrill} />}
      {adding && <AddOperation ledger={ledger} onSubmit={onAdd} onClose={closeAdd} />}
    </>
  );
}

export function App() {
  const state = useLedger();
  if (state.error && !state.ledger) {
    return (
      <div className="splash splash--error">
        <h1>Не удалось открыть отчёт</h1>
        <p>{state.error}</p>
        <button type="button" className="btn" onClick={() => state.reset()}>
          Сбросить к тестовым данным
        </button>
      </div>
    );
  }
  if (!state.ledger) {
    return (
      <div className="splash" aria-busy="true">
        <div className="spinner" />
        <p>Загружаю учётную базу (SQLite в браузере)…</p>
      </div>
    );
  }
  return <Dashboard ledger={state.ledger} state={state} />;
}
