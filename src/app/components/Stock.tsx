import { formatDate, formatQty, formatRub } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import { Num, type DrillSpec } from '../ui.tsx';

/** Остатки по партиям FIFO на конец периода и движение товара за период. */
export function Stock({ report, onDrill }: { report: Report; onDrill: (s: DrillSpec) => void }) {
  const { stock, movement, movementCheck, period } = report;
  const moving = movement.filter((m) => m.opening_qty || m.purchased_qty || m.sold_qty || m.closing_qty);
  const sum = (f: (m: (typeof movement)[number]) => number) => moving.reduce((s, m) => s + f(m), 0);

  return (
    <div className="grid-2">
      <div className="card">
        <h3 className="card__title">Партии на складе на {formatDate(period.to)}</h3>
        {stock.byProduct.filter((p) => p.qty > 0).length === 0 && <p className="muted">Остатков нет.</p>}
        {stock.byProduct
          .filter((p) => p.qty > 0)
          .map((p) => (
            <div key={p.productId} className="lots">
              <div className="lots__head">
                <b>{p.name}</b>
                <span>
                  {formatQty(p.qty)} · <Num value={p.value} spec={{ metric: 'stock', productId: p.productId }} onDrill={onDrill} />
                </span>
              </div>
              <div className="table-wrap">
              <table className="table table--mini">
                <thead>
                  <tr>
                    <th>Партия</th>
                    <th className="r">Цена закупки</th>
                    <th className="r">Пришло</th>
                    <th className="r">Осталось</th>
                    <th className="r">Стоимость</th>
                  </tr>
                </thead>
                <tbody>
                  {p.lots.map((l) => (
                    <tr key={l.receipt_id} className={l.qty_left === 0 ? 'row-depleted' : ''}>
                      <td>
                        {l.doc ?? `#${l.receipt_id}`} от {formatDate(l.receipt_date)}
                      </td>
                      <td className="r">{formatRub(l.unit_cost)}</td>
                      <td className="r">{l.qty_received}</td>
                      <td className="r">{l.qty_left === 0 ? 'продано' : l.qty_left}</td>
                      <td className="r">{formatRub(l.value_left)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          ))}
        <p className="muted small">Следующая продажа спишется с верхней непроданной партии: так работает FIFO.</p>
      </div>

      <div className="card">
        <h3 className="card__title">Движение товара за период, по себестоимости</h3>
        <div className="table-wrap">
          <table className="table table--mini">
            <thead>
              <tr>
                <th>Товар</th>
                <th className="r">На начало</th>
                <th className="r">+ Закуплено</th>
                <th className="r">− Продано (FIFO)</th>
                <th className="r">= На конец</th>
              </tr>
            </thead>
            <tbody>
              {moving.map((m) => (
                <tr key={m.product_id}>
                  <td>{m.product_name}</td>
                  <td className="r">
                    {formatRub(m.opening_value)}
                    <span className="cell-note">{m.opening_qty} шт.</span>
                  </td>
                  <td className="r">
                    {formatRub(m.purchased_value)}
                    <span className="cell-note">{m.purchased_qty} шт.</span>
                  </td>
                  <td className="r">
                    {formatRub(m.sold_cost)}
                    <span className="cell-note">{m.sold_qty} шт.</span>
                  </td>
                  <td className="r">
                    <b>{formatRub(m.closing_value)}</b>
                    <span className="cell-note">{m.closing_qty} шт.</span>
                  </td>
                </tr>
              ))}
            </tbody>
            {moving.length > 1 && (
              <tfoot>
                <tr>
                  <td>Итого</td>
                  <td className="r">{formatRub(sum((m) => m.opening_value))}</td>
                  <td className="r">{formatRub(sum((m) => m.purchased_value))}</td>
                  <td className="r">{formatRub(sum((m) => m.sold_cost))}</td>
                  <td className="r">{formatRub(sum((m) => m.closing_value))}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className={`check ${movementCheck.ok ? 'check--ok' : 'check--bad'}`}>
          {movementCheck.ok
            ? '✓ Сверка: остаток на начало + закупки − себестоимость продаж = остаток на конец, и он совпадает с остатком по партиям.'
            : `⚠ Сверка не сошлась: ${movementCheck.problems.join('; ')}`}
        </p>
      </div>
    </div>
  );
}
