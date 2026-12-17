import { useEffect, type ReactNode } from 'react';
import { MAIN_EXPENSE_CATEGORIES, categoryName, marketplaceName, type ExpenseCategory } from '../../core/domain.ts';
import type { AllocationDetail, ExpenseDetail, Ledger, SaleDetail } from '../../core/ledger.ts';
import { formatDate, formatQty, formatRub, plural } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import { sumRows } from '../../core/summary.ts';
import { METRIC_NAMES, MpTag, type DrillSpec } from '../ui.tsx';

const FORMULAS: Record<DrillSpec['metric'], string> = {
  profit: 'Прибыль = выручка − себестоимость по FIFO − расходы маркетплейсов',
  revenue: 'Выручка = Σ количество × цена продажи',
  cogs: 'Себестоимость = Σ списанные по FIFO штуки × цена закупки их партии',
  expenses: 'Расходы = Σ удержаний маркетплейса (комиссия, логистика, реклама…), отнесённых на период',
  stock: 'Деньги в остатках = Σ непроданные штуки партии × цена закупки партии',
};

function matchCategory(e: ExpenseDetail, category: ExpenseCategory | null | undefined): boolean {
  if (!category) return true;
  if (category === 'other') return !MAIN_EXPENSE_CATEGORIES.includes(e.category);
  return e.category === category;
}

/** Значение показателя по сводному SQL-отчёту — с ним сверяется сумма строк детализации. */
function reportValue(report: Report, spec: DrillSpec): number | null {
  if (spec.saleId) return null;
  if (spec.metric === 'stock') {
    return report.stock.byProduct.filter((p) => !spec.productId || p.productId === spec.productId).reduce((s, p) => s + p.value, 0);
  }
  const t = sumRows(report.rows.filter((r) => (!spec.productId || r.product_id === spec.productId) && (!spec.marketplace || r.marketplace === spec.marketplace)));
  if (spec.metric === 'expenses' && spec.category) {
    return spec.category === 'commission' || spec.category === 'logistics' || spec.category === 'ads' ? t[spec.category] : t.other;
  }
  return t[spec.metric];
}

function SaleBlock(props: { sale: SaleDetail; allocations: AllocationDetail[]; expenses: ExpenseDetail[]; show: { revenue: boolean; cogs: boolean; expenses: boolean } }) {
  const { sale: s, allocations, expenses, show } = props;
  const cogs = allocations.reduce((x, a) => x + a.cost, 0);
  const exp = expenses.reduce((x, e) => x + e.amount, 0);
  const total = (show.revenue ? s.revenue : 0) - (show.cogs ? cogs : 0) - (show.expenses ? exp : 0);
  const onlyExpenses = !show.revenue && !show.cogs;
  return (
    <div className="dsale">
      <div className="dsale__head">
        <span>
          {formatDate(s.sale_date)} <MpTag code={s.marketplace} /> {s.product_name}, {s.qty} шт.
        </span>
        <b className={total < 0 && show.revenue ? 'bad' : ''}>{onlyExpenses ? formatRub(exp) : show.revenue ? formatRub(total) : formatRub(cogs)}</b>
      </div>
      <table className="dlines">
        <tbody>
          {show.revenue && (
            <tr>
              <td>Выручка: {s.qty} × {formatRub(s.unit_price)}</td>
              <td className="r">{formatRub(s.revenue)}</td>
            </tr>
          )}
          {show.cogs &&
            allocations.map((a) => (
              <tr key={a.receipt_id} className="dlines__cost">
                <td>
                  {show.revenue ? '− ' : ''}партия {a.receipt_doc ?? `#${a.receipt_id}`} от {formatDate(a.receipt_date)}: {a.qty} × {formatRub(a.unit_cost)}
                </td>
                <td className="r">{show.revenue ? `−${formatRub(a.cost)}` : formatRub(a.cost)}</td>
              </tr>
            ))}
          {show.cogs && s.shortage_qty > 0 && (
            <tr className="dlines__warn">
              <td>⚠ не хватило поступлений на {s.shortage_qty} шт.: себестоимость по ним не посчитана</td>
              <td className="r">?</td>
            </tr>
          )}
          {show.expenses &&
            expenses.map((e) => (
              <tr key={e.id} className="dlines__cost">
                <td>
                  {onlyExpenses ? '' : '− '}
                  {e.category_name.toLowerCase()} <span className="muted">({e.source === 'manual' ? 'ввод вручную' : `операция ${e.external_id}`})</span>
                </td>
                <td className="r">{onlyExpenses ? formatRub(e.amount) : `−${formatRub(e.amount)}`}</td>
              </tr>
            ))}
          {show.expenses && expenses.length === 0 && (
            <tr className="dlines__warn">
              <td>расходов по продаже нет{show.revenue ? ': проверьте, пришли ли удержания площадки' : ''}</td>
              <td className="r">0 ₽</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Drill(props: { ledger: Ledger; report: Report; spec: DrillSpec; onClose: () => void }) {
  const { ledger, report, spec, onClose } = props;
  const period = report.period;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filter = { ...period, productId: spec.productId ?? null, marketplace: spec.marketplace ?? null };
  const productName = spec.productId ? ledger.products().find((p) => p.id === spec.productId)?.name : null;
  const scope = [
    productName,
    spec.marketplace ? marketplaceName(spec.marketplace) : null,
    spec.category ? (spec.category === 'other' ? 'прочие расходы' : categoryName(spec.category).toLowerCase()) : null,
  ].filter(Boolean);

  let title = METRIC_NAMES[spec.metric];
  let lines = 0;
  let sum = 0;
  let body: ReactNode;

  if (spec.metric === 'stock') {
    const lots = ledger.stock(period.to).filter((l) => l.qty_left > 0 && (!spec.productId || l.product_id === spec.productId));
    sum = lots.reduce((s, l) => s + l.value_left, 0);
    lines = lots.length;
    body = (
      <table className="dlines dlines--wide">
        <tbody>
          {lots.map((l) => (
            <tr key={l.receipt_id}>
              <td>
                {l.product_name}, партия {l.doc ?? `#${l.receipt_id}`} от {formatDate(l.receipt_date)}: осталось {l.qty_left} из {l.qty_received} × {formatRub(l.unit_cost)}
              </td>
              <td className="r">{formatRub(l.value_left)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
    title += ` на ${formatDate(period.to)}`;
  } else if (spec.metric === 'expenses' && !spec.saleId) {
    const exps = ledger.expensesDetail({ ...filter, category: null }).filter((e) => matchCategory(e, spec.category));
    sum = exps.reduce((s, e) => s + e.amount, 0);
    lines = exps.length;
    const byCat = new Map<string, number>();
    for (const e of exps) byCat.set(e.category_name, (byCat.get(e.category_name) ?? 0) + e.amount);
    body = (
      <>
        {byCat.size > 1 && (
          <div className="dchips">
            {[...byCat.entries()].map(([k, v]) => (
              <span key={k} className="chip">
                {k}: <b>{formatRub(v)}</b>
              </span>
            ))}
          </div>
        )}
        <table className="dlines dlines--wide">
          <tbody>
            {exps.map((e) => (
              <tr key={e.id}>
                <td>
                  {formatDate(e.period_date)} <MpTag code={e.marketplace} /> {e.product_name ?? 'без товара'} · {e.category_name.toLowerCase()}{' '}
                  <span className="muted">({e.source === 'manual' ? 'ввод вручную' : `операция ${e.external_id}`})</span>
                </td>
                <td className="r">{formatRub(e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  } else {
    let sales = ledger.salesDetail(filter);
    if (spec.saleId) sales = sales.filter((s) => s.id === spec.saleId);
    const allocs = ledger.allocationsDetail(filter);
    const exps = ledger.expensesDetail({ ...filter, category: null });
    const show = {
      revenue: spec.metric === 'revenue' || spec.metric === 'profit',
      cogs: spec.metric === 'cogs' || spec.metric === 'profit',
      expenses: spec.metric === 'profit' || spec.metric === 'expenses',
    };
    // Расходы, отнесённые на период, но не привязанные к продаже (хранение, штрафы и т.п.).
    const loose = spec.saleId ? [] : exps.filter((e) => e.sale_id === null);
    for (const s of sales) {
      const a = allocs.filter((x) => x.sale_id === s.id);
      const e = exps.filter((x) => x.sale_id === s.id);
      sum += (show.revenue ? s.revenue : 0) - (show.cogs ? a.reduce((x, y) => x + y.cost, 0) : 0) - (show.expenses ? e.reduce((x, y) => x + y.amount, 0) : 0);
      lines += 1;
    }
    if (show.expenses) sum -= spec.metric === 'profit' ? loose.reduce((x, y) => x + y.amount, 0) : 0;
    if (spec.metric === 'expenses') sum = -sum;
    if (spec.metric === 'cogs') sum = Math.abs(sum);
    if (spec.saleId && sales[0]) title = `Продажа ${formatDate(sales[0].sale_date)}: ${METRIC_NAMES[spec.metric].toLowerCase()}`;
    body = (
      <>
        {sales.length === 0 && <p className="muted">Продаж за период нет.</p>}
        {sales.map((s) => (
          <SaleBlock
            key={s.id}
            sale={s}
            allocations={allocs.filter((x) => x.sale_id === s.id)}
            expenses={exps.filter((x) => x.sale_id === s.id)}
            show={show}
          />
        ))}
        {spec.metric === 'profit' && loose.length > 0 && (
          <div className="dsale">
            <div className="dsale__head">
              <span>Расходы без привязки к продаже</span>
              <b>−{formatRub(loose.reduce((x, y) => x + y.amount, 0))}</b>
            </div>
            <table className="dlines">
              <tbody>
                {loose.map((e) => (
                  <tr key={e.id}>
                    <td>
                      {formatDate(e.period_date)} <MpTag code={e.marketplace} /> {e.category_name.toLowerCase()}
                    </td>
                    <td className="r">−{formatRub(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  }

  const expected = reportValue(report, spec);
  const ok = expected === null || expected === sum;
  const revenueForMargin =
    spec.metric === 'profit' && !spec.saleId
      ? sumRows(report.rows.filter((r) => (!spec.productId || r.product_id === spec.productId) && (!spec.marketplace || r.marketplace === spec.marketplace))).revenue
      : null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drill-title" onClick={(e) => e.stopPropagation()}>
        <header className="drawer__head">
          <div>
            <p className="drawer__kicker">
              {spec.metric === 'stock' ? `Остатки на ${formatDate(period.to)}` : `${formatDate(period.from)} – ${formatDate(period.to)}`}
              {scope.length > 0 && ` · ${scope.join(' · ')}`}
            </p>
            <h2 id="drill-title">{title}</h2>
            <p className="drawer__total">{formatRub(sum)}</p>
            {revenueForMargin !== null && revenueForMargin > 0 && (
              <p className="muted small">маржинальность {((100 * sum) / revenueForMargin).toFixed(2).replace('.', ',')}%</p>
            )}
          </div>
          <button type="button" className="icon-btn icon-btn--lg" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </header>
        <p className="formula">{FORMULAS[spec.metric]}</p>
        <div className="drawer__body">{body}</div>
        <footer className={`check ${ok ? 'check--ok' : 'check--bad'}`}>
          {expected === null
            ? `${lines} ${plural(lines, ['операция', 'операции', 'операций'])} в детализации.`
            : ok
              ? `✓ Сумма по ${lines} ${spec.metric === 'stock' ? plural(lines, ['партии', 'партиям', 'партиям']) : plural(lines, ['строке', 'строкам', 'строкам'])} (${formatRub(sum)}) совпадает с показателем в сводном SQL-отчёте.`
              : `⚠ Сумма строк ${formatRub(sum)} не совпадает с отчётом ${formatRub(expected)}.`}
          {spec.metric === 'stock' && lines > 0 && ` Всего ${formatQty(ledger.stock(period.to).filter((l) => !spec.productId || l.product_id === spec.productId).reduce((s, l) => s + l.qty_left, 0))}.`}
        </footer>
      </aside>
    </div>
  );
}
