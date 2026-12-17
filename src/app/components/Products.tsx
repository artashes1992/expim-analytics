import { Fragment, useState } from 'react';
import type { Marketplace } from '../../core/domain.ts';
import { formatQty, formatRub } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import { sumRows, type Totals } from '../../core/summary.ts';
import { MpTag, Num, Pct, type DrillSpec } from '../ui.tsx';

interface Row {
  productId: number;
  name: string;
  totals: Totals;
  stockQty: number;
  stockValue: number;
  byMp: { marketplace: Marketplace; totals: Totals }[];
}

/** Товары: прибыль, маржа и остатки. Строку можно раскрыть по площадкам, любое число — детализировать. */
export function Products({ report, onDrill }: { report: Report; onDrill: (s: DrillSpec) => void }) {
  const [open, setOpen] = useState<Record<number, boolean>>({});

  const rows: Row[] = [];
  const ids = new Set<number>([...report.byProduct.map((g) => g.productId!), ...report.stock.byProduct.map((p) => p.productId)]);
  for (const id of ids) {
    const g = report.byProduct.find((x) => x.productId === id);
    const s = report.stock.byProduct.find((x) => x.productId === id);
    rows.push({
      productId: id,
      name: g?.name ?? s!.name,
      totals: g?.totals ?? sumRows([]),
      stockQty: s?.qty ?? 0,
      stockValue: s?.value ?? 0,
      byMp: (g?.rows ?? [])
        .filter((r) => r.marketplace)
        .map((r) => ({ marketplace: r.marketplace as Marketplace, totals: sumRows([r]) }))
        .sort((a, b) => b.totals.profit - a.totals.profit),
    });
  }
  rows.sort((a, b) => b.totals.profit - a.totals.profit || b.stockValue - a.stockValue);
  const maxProfit = Math.max(1, ...rows.map((r) => Math.abs(r.totals.profit)));

  const cells = (t: Totals, spec: Omit<DrillSpec, 'metric'>) => (
    <>
      <td className="r">{t.qtySold ? formatQty(t.qtySold) : '—'}</td>
      <td className="r">
        <Num value={t.revenue} spec={{ ...spec, metric: 'revenue' }} onDrill={onDrill} />
      </td>
      <td className="r">
        <Num value={t.cogs} spec={{ ...spec, metric: 'cogs' }} onDrill={onDrill} />
      </td>
      <td className="r">
        <Num value={t.expenses} spec={{ ...spec, metric: 'expenses' }} onDrill={onDrill} />
      </td>
      <td className="r">
        <Num value={t.profit} tone="auto" spec={{ ...spec, metric: 'profit' }} onDrill={onDrill} />
      </td>
      <td className="r">
        <Pct value={t.margin} />
      </td>
    </>
  );

  return (
    <div className="card card--flush">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Товар</th>
              <th className="r">Продано</th>
              <th className="r">Выручка</th>
              <th className="r">Себестоимость</th>
              <th className="r">Расходы МП</th>
              <th className="r">Прибыль</th>
              <th className="r">Маржа</th>
              <th className="r">Остаток</th>
              <th className="r">В остатке, ₽</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="muted center">
                  Нет данных за период
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <Fragment key={r.productId}>
                <tr className="row-main">
                  <td>
                    {r.byMp.length > 0 ? (
                      <button
                        type="button"
                        className="expander"
                        aria-expanded={!!open[r.productId]}
                        onClick={() => setOpen((o) => ({ ...o, [r.productId]: !o[r.productId] }))}
                      >
                        <span className="expander__icon">{open[r.productId] ? '▾' : '▸'}</span>
                        <b>{r.name}</b>
                        <span className="muted small">{r.byMp.length > 1 ? `${r.byMp.length} площадки` : '1 площадка'}</span>
                      </button>
                    ) : (
                      <span className="expander expander--static">
                        <b>{r.name}</b>
                        <span className="muted small">нет продаж</span>
                      </span>
                    )}
                    <span className="profitbar" aria-hidden="true">
                      <i className={r.totals.profit < 0 ? 'neg' : ''} style={{ width: `${(100 * Math.abs(r.totals.profit)) / maxProfit}%` }} />
                    </span>
                  </td>
                  {cells(r.totals, { productId: r.productId })}
                  <td className="r">{r.stockQty ? formatQty(r.stockQty) : '—'}</td>
                  <td className="r">
                    {r.stockValue ? <Num value={r.stockValue} spec={{ metric: 'stock', productId: r.productId }} onDrill={onDrill} /> : '—'}
                  </td>
                </tr>
                {open[r.productId] &&
                  r.byMp.map((m) => (
                    <tr key={m.marketplace} className="row-sub">
                      <td>
                        <span className="indent">
                          <MpTag code={m.marketplace} />
                        </span>
                      </td>
                      {cells(m.totals, { productId: r.productId, marketplace: m.marketplace })}
                      <td />
                      <td />
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr>
                <td>Итого</td>
                {cells(report.totals, {})}
                <td className="r">{formatQty(report.stock.qty)}</td>
                <td className="r">{formatRub(report.stock.value)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
