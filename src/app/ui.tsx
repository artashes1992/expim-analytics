// Мелкие общие элементы интерфейса.

import type { ReactNode } from 'react';
import type { ExpenseCategory, Marketplace } from '../core/domain.ts';
import { formatPct, formatRub } from '../core/money.ts';

export type Metric = 'profit' | 'revenue' | 'cogs' | 'expenses' | 'stock';

/** Что раскрыть в панели детализации. */
export interface DrillSpec {
  metric: Metric;
  productId?: number | null;
  marketplace?: Marketplace | null;
  category?: ExpenseCategory | null;
  /** Одна продажа (из журнала). */
  saleId?: number | null;
}

export const METRIC_NAMES: Record<Metric, string> = {
  profit: 'Прибыль',
  revenue: 'Выручка',
  cogs: 'Себестоимость (FIFO)',
  expenses: 'Расходы маркетплейсов',
  stock: 'Деньги в остатках',
};

/** Число-ссылка: по клику открывает детализацию показателя. */
export function Num(props: { value: number; spec: DrillSpec; onDrill: (s: DrillSpec) => void; tone?: 'auto' | 'plain'; title?: string }) {
  const { value, spec, onDrill, tone = 'plain' } = props;
  const cls = tone === 'auto' ? (value < 0 ? 'num num--bad' : value > 0 ? 'num num--good' : 'num') : 'num';
  return (
    <button type="button" className={`${cls} num--link`} onClick={() => onDrill(spec)} title={props.title ?? 'Из каких операций сложилось'}>
      {formatRub(value)}
    </button>
  );
}

export function Pct({ value }: { value: number | null }) {
  const cls = value === null ? 'pct' : value < 0 ? 'pct pct--bad' : 'pct';
  return <span className={cls}>{formatPct(value)}</span>;
}

export function MpTag({ code }: { code: string | null }) {
  if (code === 'ozon') return <span className="mp mp--ozon">Ozon</span>;
  if (code === 'wb') return <span className="mp mp--wb">WB</span>;
  return <span className="mp">—</span>;
}

export function Section(props: { id: string; title: string; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="section" id={props.id} aria-labelledby={`${props.id}-title`}>
      <div className="section__head">
        <div>
          <h2 id={`${props.id}-title`}>{props.title}</h2>
          {props.hint && <p className="section__hint">{props.hint}</p>}
        </div>
        {props.actions && <div className="section__actions">{props.actions}</div>}
      </div>
      {props.children}
    </section>
  );
}

export function Delta({ before, after, inverse = false }: { before: number; after: number; inverse?: boolean }) {
  const d = after - before;
  if (d === 0) return null;
  const good = inverse ? d < 0 : d > 0;
  return (
    <span className={`delta ${good ? 'delta--good' : 'delta--bad'}`} title={`Было ${formatRub(before)}`}>
      {d > 0 ? '+' : '−'}
      {formatRub(Math.abs(d))}
    </span>
  );
}
