import { SOURCE_LABELS, type Source } from '../../core/domain.ts';
import { FEED_LABELS, type FeedKey, type Ledger } from '../../core/ledger.ts';
import { formatDate, formatRub } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import { MpTag, Num, type DrillSpec } from '../ui.tsx';

type Tab = 'sales' | 'receipts' | 'expenses' | 'api' | 'control';

function SourceCell({ source, id }: { source: string; id: string | null }) {
  return (
    <span className={`src src--${source}`}>
      {SOURCE_LABELS[source as Source] ?? source}
      {id && <span className="src__id">{id}</span>}
    </span>
  );
}

function DeleteBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" onClick={onClick} title="Удалить операцию, добавленную вручную" aria-label="Удалить">
      ✕
    </button>
  );
}

export function controlIssues(report: Report): number {
  return report.shortages.length + report.salesWithoutCommission.length + report.unmapped.length + (report.movementCheck.ok ? 0 : 1);
}

export function Journal(props: {
  ledger: Ledger;
  report: Report;
  tab: Tab;
  onTab: (t: Tab) => void;
  onDrill: (s: DrillSpec) => void;
  onDelete: (eventId: string) => void;
  onImport: (feed: FeedKey) => void;
}) {
  const { ledger, report, tab, onTab, onDrill, onDelete, onImport } = props;
  const p = report.period;
  const sales = ledger.salesDetail(p);
  const receipts = ledger.receipts(p);
  const expenses = ledger.expensesDetail(p);
  const batches = ledger.batches();
  const changes = ledger.changes();
  const issues = controlIssues(report);
  const lots = new Map(report.stock.byProduct.flatMap((x) => x.lots).map((l) => [l.receipt_id, l.qty_left]));

  const tabs: { key: Tab; label: string; count?: number; alert?: boolean }[] = [
    { key: 'sales', label: 'Продажи', count: sales.length },
    { key: 'receipts', label: 'Поступления', count: receipts.length },
    { key: 'expenses', label: 'Расходы', count: expenses.length },
    { key: 'api', label: 'Загрузки из API', count: batches.length },
    { key: 'control', label: 'Контроль данных', count: issues, alert: issues > 0 },
  ];

  return (
    <div className="card card--flush">
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'tab tab--on' : 'tab'} onClick={() => onTab(t.key)}>
            {t.label}
            {t.count !== undefined && <span className={`tab__count${t.alert ? ' tab__count--alert' : ''}`}>{t.key === 'control' && !t.alert ? '✓' : t.count}</span>}
          </button>
        ))}
      </div>

      {tab === 'sales' && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Дата</th>
                <th>Площадка</th>
                <th>Товар</th>
                <th className="r">Кол-во × цена</th>
                <th className="r">Выручка</th>
                <th className="r">Себестоимость</th>
                <th className="r">Расходы МП</th>
                <th className="r">Прибыль</th>
                <th>Источник</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sales.length === 0 && (
                <tr>
                  <td colSpan={10} className="muted center">
                    Продаж за период нет
                  </td>
                </tr>
              )}
              {sales.map((s) => (
                <tr key={s.id}>
                  <td>{formatDate(s.sale_date)}</td>
                  <td>
                    <MpTag code={s.marketplace} />
                  </td>
                  <td>{s.product_name}</td>
                  <td className="r">
                    {s.qty} × {formatRub(s.unit_price)}
                  </td>
                  <td className="r">{formatRub(s.revenue)}</td>
                  <td className="r">
                    {formatRub(s.cogs)}
                    {s.shortage_qty > 0 && <span className="cell-note bad">не хватило {s.shortage_qty} шт.</span>}
                  </td>
                  <td className="r">{formatRub(s.expenses)}</td>
                  <td className="r">
                    <Num value={s.revenue - s.cogs - s.expenses} tone="auto" spec={{ metric: 'profit', saleId: s.id }} onDrill={onDrill} />
                  </td>
                  <td>
                    <SourceCell source={s.source} id={s.source === 'manual' ? null : s.external_id} />
                  </td>
                  <td>{s.source === 'manual' && <DeleteBtn onClick={() => onDelete(s.external_id)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'receipts' && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Дата</th>
                <th>Документ</th>
                <th>Товар</th>
                <th className="r">Кол-во</th>
                <th className="r">Цена закупки</th>
                <th className="r">Сумма</th>
                <th className="r">Осталось на {formatDate(p.to)}</th>
                <th>Источник</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {receipts.length === 0 && (
                <tr>
                  <td colSpan={9} className="muted center">
                    Поступлений за период нет
                  </td>
                </tr>
              )}
              {receipts.map((r) => (
                <tr key={r.id}>
                  <td>{formatDate(r.receipt_date)}</td>
                  <td>{r.source === 'manual' ? '—' : r.external_id}</td>
                  <td>{r.product_name}</td>
                  <td className="r">{r.qty}</td>
                  <td className="r">{formatRub(r.unit_cost)}</td>
                  <td className="r">{formatRub(r.qty * r.unit_cost)}</td>
                  <td className="r">{lots.get(r.id) ?? 0} шт.</td>
                  <td>
                    <SourceCell source={r.source} id={null} />
                  </td>
                  <td>{r.source === 'manual' && r.external_id && <DeleteBtn onClick={() => onDelete(r.external_id!)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Дата</th>
                <th>Площадка</th>
                <th>Товар</th>
                <th>Статья</th>
                <th className="r">Сумма</th>
                <th>Источник</th>
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted center">
                    Расходов за период нет
                  </td>
                </tr>
              )}
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td>{formatDate(e.period_date)}</td>
                  <td>
                    <MpTag code={e.marketplace} />
                  </td>
                  <td>{e.product_name ?? '—'}</td>
                  <td>{e.category_name}</td>
                  <td className="r">{formatRub(e.amount)}</td>
                  <td>
                    <SourceCell source={e.source} id={e.source === 'manual' ? null : `операция ${e.external_id}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small pad">Расходы, привязанные к продаже, относятся на дату продажи. Удалить их можно вместе с продажей.</p>
        </div>
      )}

      {tab === 'api' && (
        <div className="pad">
          <p className="muted">
            Продажи и расходы приходят из «ответов API» Ozon и WB (имитация, файлы <code>data/mock-api</code>). Загрузка идемпотентна: ключ записи — id
            операции на площадке. Попробуйте повторить загрузку или получить корректировку задним числом.
          </p>
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => onImport('ozon')}>
              Повторить загрузку Ozon
            </button>
            <button type="button" className="btn" onClick={() => onImport('wb')}>
              Повторить загрузку WB
            </button>
            <button type="button" className="btn btn--warn" onClick={() => onImport('wbRecalc')}>
              Получить пересчёт WB за 06.12 (логистика 50 → 80 ₽)
            </button>
          </div>
          <div className="table-wrap">
            <table className="table table--mini">
              <thead>
                <tr>
                  <th>Загружено</th>
                  <th>Что</th>
                  <th className="r">Получено</th>
                  <th className="r">Новых</th>
                  <th className="r">Изменено</th>
                  <th className="r">Без изменений</th>
                  <th className="r">Не сопоставлено</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="nowrap">{b.loaded_at}</td>
                    <td>
                      <MpTag code={b.marketplace} /> {b.label.replace(/^(Ozon|WB): /, '')}
                    </td>
                    <td className="r">{b.rows_received}</td>
                    <td className="r">{b.rows_inserted}</td>
                    <td className={`r${b.rows_updated ? ' warn' : ''}`}>{b.rows_updated}</td>
                    <td className="r">{b.rows_unchanged}</td>
                    <td className={`r${b.rows_unmapped ? ' bad' : ''}`}>{b.rows_unmapped}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4>Изменения задним числом</h4>
          {changes.length === 0 ? (
            <p className="muted">Пока не было: повторные загрузки вернули те же данные.</p>
          ) : (
            <ul className="changes">
              {changes.map((c) => (
                <li key={c.id}>
                  {c.description}: {c.field === 'amount' || c.field === 'unit_price' ? 'сумма' : c.field}{' '}
                  <s>{c.field === 'amount' || c.field === 'unit_price' ? formatRub(Number(c.old_value)) : c.old_value}</s> →{' '}
                  <b>{c.field === 'amount' || c.field === 'unit_price' ? formatRub(Number(c.new_value)) : c.new_value}</b>
                  <span className="muted"> · загрузка №{c.batch_id}</span>
                </li>
              ))}
            </ul>
          )}
          {batches.length > 2 && (
            <p className="muted small">
              Повторные загрузки сохраняются в журнале. Убрать их можно кнопкой «Сбросить к тестовым данным» внизу страницы.
            </p>
          )}
          <p className="muted small">Доступные выгрузки: {Object.values(FEED_LABELS).join('; ')}.</p>
        </div>
      )}

      {tab === 'control' && (
        <div className="pad control">
          <p className={`check ${report.movementCheck.ok ? 'check--ok' : 'check--bad'}`}>
            {report.movementCheck.ok ? '✓ Остатки по партиям сходятся с движением товара.' : `⚠ ${report.movementCheck.problems.join('; ')}`}
          </p>
          {report.shortages.length === 0 ? (
            <p className="check check--ok">✓ Всем продажам хватило поступлений: себестоимость посчитана полностью.</p>
          ) : (
            <div className="check check--bad">
              ⚠ Продажи без поступлений, себестоимость неполная:
              <ul>
                {report.shortages.map((s) => (
                  <li key={s.sale_id}>
                    {formatDate(s.sale_date)}, <MpTag code={s.marketplace} /> {s.product_name}: не хватило {s.shortage_qty} из {s.qty} шт.
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.salesWithoutCommission.length === 0 ? (
            <p className="check check--ok">✓ По каждой продаже есть комиссия маркетплейса.</p>
          ) : (
            <div className="check check--warn">
              ⚠ Продажи без комиссии: финансовые операции могли ещё не прийти из API (или комиссию не указали при ручном вводе).
              <ul>
                {report.salesWithoutCommission.map((s) => (
                  <li key={s.id}>
                    {formatDate(s.sale_date)}, <MpTag code={s.marketplace} /> {s.product_name} · {SOURCE_LABELS[s.source as Source] ?? s.source}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.unmapped.length === 0 ? (
            <p className="check check--ok">✓ Все записи из API сопоставлены с товарами справочника.</p>
          ) : (
            <div className="check check--bad">
              ⚠ Записи API с неизвестным id товара (нужно добавить соответствие в справочник):
              <ul>
                {report.unmapped.map((u, i) => (
                  <li key={i}>
                    загрузка №{u.batch_id}, {u.entity} {u.external_id}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export type { Tab as JournalTab };
