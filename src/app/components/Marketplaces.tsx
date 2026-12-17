import type { ExpenseCategory, Marketplace } from '../../core/domain.ts';
import { formatPct, share } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import type { Totals } from '../../core/summary.ts';
import { MpTag, Num, Pct, type DrillSpec, type Metric } from '../ui.tsx';

type Line =
  | { kind: 'money'; label: string; metric: Metric; category?: ExpenseCategory; get: (t: Totals) => number; expense?: boolean; strong?: boolean }
  | { kind: 'pct'; label: string; get: (t: Totals) => number | null; strong?: boolean };

const LINES: Line[] = [
  { kind: 'money', label: 'Выручка', metric: 'revenue', get: (t) => t.revenue },
  { kind: 'money', label: 'Себестоимость (FIFO)', metric: 'cogs', get: (t) => t.cogs },
  { kind: 'money', label: 'Комиссия', metric: 'expenses', category: 'commission', get: (t) => t.commission, expense: true },
  { kind: 'money', label: 'Логистика', metric: 'expenses', category: 'logistics', get: (t) => t.logistics, expense: true },
  { kind: 'money', label: 'Реклама', metric: 'expenses', category: 'ads', get: (t) => t.ads, expense: true },
  { kind: 'money', label: 'Прочие расходы', metric: 'expenses', category: 'other', get: (t) => t.other, expense: true },
  { kind: 'money', label: 'Расходы МП итого', metric: 'expenses', get: (t) => t.expenses, strong: true },
  { kind: 'pct', label: 'Расходы МП, % выручки', get: (t) => share(t.expenses, t.revenue) },
  { kind: 'money', label: 'Прибыль', metric: 'profit', get: (t) => t.profit, strong: true },
  { kind: 'pct', label: 'Маржинальность', get: (t) => t.margin, strong: true },
];

/** Сравнение площадок: все статьи в одной таблице, самая крупная статья расходов подсвечена. */
export function Marketplaces({ report, onDrill }: { report: Report; onDrill: (s: DrillSpec) => void }) {
  const cols: { key: string; marketplace: Marketplace | null; totals: Totals }[] = [
    ...report.byMarketplace.map((g) => ({ key: g.key, marketplace: g.marketplace as Marketplace | null, totals: g.totals })),
  ];
  if (cols.length === 0) return <div className="card muted">Нет продаж за период.</div>;
  const showTotal = cols.length > 1;

  // Самая крупная статья расходов среди площадок
  let maxExpense = 0;
  for (const c of cols) for (const l of LINES) if (l.kind === 'money' && l.expense) maxExpense = Math.max(maxExpense, l.get(c.totals));
  const visible = LINES.filter((l) => !(l.kind === 'money' && l.category === 'other' && report.totals.other === 0));

  return (
    <div className="card card--flush">
      <div className="table-wrap">
        <table className="table table--compare">
          <thead>
            <tr>
              <th>Показатель</th>
              {cols.map((c) => (
                <th key={c.key} className="r">
                  <MpTag code={c.marketplace} />
                </th>
              ))}
              {showTotal && <th className="r">Итого</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((l) => (
              <tr key={l.label} className={l.strong ? 'row-strong' : l.kind === 'money' && l.expense ? 'row-expense' : ''}>
                <td>{l.label}</td>
                {[...cols, ...(showTotal ? [{ key: 'total', marketplace: null, totals: report.totals }] : [])].map((c) => {
                  if (l.kind === 'pct') {
                    return (
                      <td key={c.key} className="r">
                        <Pct value={l.get(c.totals)} />
                      </td>
                    );
                  }
                  const v = l.get(c.totals);
                  const hot = l.expense && c.key !== 'total' && v > 0 && v === maxExpense;
                  return (
                    <td key={c.key} className={`r${hot ? ' hot' : ''}`} title={hot ? 'Самая крупная статья расходов' : undefined}>
                      <Num
                        value={v}
                        tone={l.metric === 'profit' ? 'auto' : 'plain'}
                        spec={{ metric: l.metric, marketplace: c.marketplace, category: l.category ?? null }}
                        onDrill={onDrill}
                      />
                      {l.expense && v > 0 && <span className="cell-note">{formatPct(share(v, c.totals.revenue))}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
