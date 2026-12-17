import { categoryName, marketplaceName, type ExpenseCategory, type Marketplace } from '../../core/domain.ts';
import { formatDate, formatPct, formatQty, formatRub, plural, share } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import type { Totals } from '../../core/summary.ts';
import { Delta, METRIC_NAMES, type DrillSpec, type Metric } from '../ui.tsx';

export interface Snapshot {
  label: string;
  totals: Totals;
  stockValue: number;
}

function Kpi(props: {
  metric: Metric;
  value: number;
  sub: string;
  primary?: boolean;
  before?: number;
  inverse?: boolean;
  onDrill: (s: DrillSpec) => void;
}) {
  const { metric, value, sub, primary, before, inverse, onDrill } = props;
  const tone = metric === 'profit' ? (value < 0 ? ' kpi--bad' : ' kpi--good') : '';
  return (
    <button type="button" className={`kpi${primary ? ' kpi--primary' : ''}${tone}`} onClick={() => onDrill({ metric })} data-metric={metric}>
      <span className="kpi__label">{METRIC_NAMES[metric]}</span>
      <span className="kpi__row">
        <span className="kpi__value">{formatRub(value)}</span>
        {before !== undefined && <Delta before={before} after={value} inverse={inverse} />}
      </span>
      <span className="kpi__sub">{sub}</span>
      <span className="kpi__more">Из чего сложилось →</span>
    </button>
  );
}

export function KpiCards({ report, snapshot, onDrill }: { report: Report; snapshot: Snapshot | null; onDrill: (s: DrillSpec) => void }) {
  const t = report.totals;
  const prev = snapshot?.totals;
  return (
    <div className="kpis">
      <Kpi metric="profit" primary value={t.profit} sub={`маржинальность ${formatPct(t.margin)}`} before={prev?.profit} onDrill={onDrill} />
      <Kpi
        metric="revenue"
        value={t.revenue}
        sub={`${t.orders} ${plural(t.orders, ['продажа', 'продажи', 'продаж'])} · ${formatQty(t.qtySold)}`}
        before={prev?.revenue}
        onDrill={onDrill}
      />
      <Kpi metric="cogs" value={t.cogs} sub={`${formatPct(share(t.cogs, t.revenue))} выручки`} before={prev?.cogs} inverse onDrill={onDrill} />
      <Kpi metric="expenses" value={t.expenses} sub={`${formatPct(share(t.expenses, t.revenue))} выручки`} before={prev?.expenses} inverse onDrill={onDrill} />
      <Kpi
        metric="stock"
        value={report.stock.value}
        sub={`${formatQty(report.stock.qty)} на ${formatDate(report.period.to)}`}
        before={snapshot?.stockValue}
        onDrill={onDrill}
      />
    </div>
  );
}

export function Insights({ report }: { report: Report }) {
  return (
    <div className="card insights">
      <h3 className="card__title">Коротко за период</h3>
      <ul>
        {report.insights.map((i, idx) => (
          <li key={idx} className={`insight insight--${i.tone}`}>
            {i.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

type SegKey = 'cogs' | ExpenseCategory | 'profit';

const SEGMENTS: { key: SegKey; label: string }[] = [
  { key: 'cogs', label: 'Себестоимость' },
  { key: 'commission', label: 'Комиссия' },
  { key: 'logistics', label: 'Логистика' },
  { key: 'ads', label: 'Реклама' },
  { key: 'other', label: 'Прочие расходы' },
  { key: 'profit', label: 'Прибыль' },
];

function segValue(t: Totals, key: SegKey): number {
  switch (key) {
    case 'cogs':
      return t.cogs;
    case 'commission':
      return t.commission;
    case 'logistics':
      return t.logistics;
    case 'ads':
      return t.ads;
    case 'profit':
      return t.profit;
    default:
      return t.other;
  }
}

function segSpec(key: SegKey, marketplace: Marketplace | null): DrillSpec {
  if (key === 'cogs') return { metric: 'cogs', marketplace };
  if (key === 'profit') return { metric: 'profit', marketplace };
  return { metric: 'expenses', marketplace, category: key };
}

/** «Куда уходит выручка»: 100%-полоса себестоимость / комиссия / логистика / реклама / прибыль. */
export function RevenueStructure({ report, onDrill }: { report: Report; onDrill: (s: DrillSpec) => void }) {
  const lines: { label: string; marketplace: Marketplace | null; totals: Totals }[] = [
    { label: 'Все площадки', marketplace: null, totals: report.totals },
    ...report.byMarketplace.map((g) => ({ label: marketplaceName(g.marketplace), marketplace: g.marketplace as Marketplace | null, totals: g.totals })),
  ];
  return (
    <div className="card structure">
      <h3 className="card__title">Куда уходит каждый рубль выручки</h3>
      {report.totals.revenue === 0 ? (
        <p className="muted">За период нет продаж.</p>
      ) : (
        <>
          {lines.map((line) => {
            const t = line.totals;
            const costs = t.cogs + t.expenses;
            const base = Math.max(t.revenue, costs) || 1;
            return (
              <div className="structure__row" key={line.label}>
                <div className="structure__name">
                  <span>{line.label}</span>
                  <span className="muted">{formatRub(t.revenue)}</span>
                </div>
                <div className="bar" role="img" aria-label={`Структура выручки: ${line.label}`}>
                  {SEGMENTS.map((s) => {
                    const v = segValue(t, s.key);
                    if (v <= 0) return null;
                    return (
                      <button
                        type="button"
                        key={s.key}
                        className={`bar__seg seg-${s.key}`}
                        style={{ width: `${(100 * v) / base}%` }}
                        title={`${s.label}: ${formatRub(v)} (${formatPct(share(v, t.revenue))} выручки)`}
                        onClick={() => onDrill(segSpec(s.key, line.marketplace))}
                      >
                        <span>{(100 * v) / base >= 8 ? `${Math.round((100 * v) / t.revenue)}%` : ''}</span>
                      </button>
                    );
                  })}
                </div>
                {t.profit < 0 && <div className="structure__loss">Убыток {formatRub(-t.profit)}: расходы больше выручки</div>}
              </div>
            );
          })}
          <div className="legend">
            {SEGMENTS.filter((s) => segValue(report.totals, s.key) !== 0).map((s) => (
              <span key={s.key} className="legend__item">
                <i className={`legend__dot seg-${s.key}`} />
                {s.key === 'cogs' || s.key === 'profit' ? s.label : categoryName(s.key)}
                <b>{formatRub(segValue(report.totals, s.key))}</b>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
