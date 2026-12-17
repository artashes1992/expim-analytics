import { formatRub, plural } from '../../core/money.ts';
import type { Report } from '../../core/report.ts';
import { SQL_TEXTS } from '../../core/sqlFiles.ts';
import { Pct } from '../ui.tsx';

export function Methodology({ report }: { report: Report }) {
  return (
    <div className="grid-2 grid-2--method">
      <div className="card method">
        <h3 className="card__title">Правила расчёта</h3>
        <ol>
          <li>
            <b>Себестоимость — по FIFO.</b> Продажа списывает штуки из самой ранней партии, у которой остался товар. Если поступление и продажа в один
            день, сначала учитывается поступление. Если товара не хватило, склад не уходит в минус: продажа попадает в «Контроль данных».
          </li>
          <li>
            <b>Расходы маркетплейсов</b> (комиссия, логистика, реклама) приходят из финансовых отчётов площадок. Расход, привязанный к продаже,
            относится на дату продажи, даже если площадка удержала его позже. Остальные расходы относятся на свою дату.
          </li>
          <li>
            <b>Прибыль</b> = выручка − себестоимость − расходы маркетплейсов. <b>Маржинальность</b> = прибыль / выручка.
          </li>
          <li>
            <b>Деньги в остатках</b> — непроданные штуки каждой партии по её цене закупки на последний день периода. Сверка: остаток на начало +
            закупки − себестоимость продаж = остаток на конец.
          </li>
          <li>
            <b>Пересчёт.</b> Любая новая операция, в том числе задним числом, или корректировка из API запускает полный пересчёт FIFO. Сразу
            меняются себестоимость, прибыль и остатки во всех отчётах.
          </li>
          <li>
            <b>Деньги хранятся в копейках</b> целыми числами. Округление происходит только при показе на экране.
          </li>
        </ol>
      </div>
      <div className="card method">
        <h3 className="card__title">Как это устроено</h3>
        <p>
          Данные лежат в SQLite: в браузере работает sql.js, в рабочей системе будет PostgreSQL. Продажи и удержания Ozon/WB загружаются из
          «ответов API» через адаптеры, которые приводят их к общему формату. Ответы API здесь имитированы файлами JSON. Загрузка идемпотентна:
          повторный ответ не создаёт дублей, изменённые записи обновляются и попадают в журнал изменений.
        </p>
        <p>
          FIFO считает функция на TypeScript, которую покрывают автотесты. Её результат — таблица <code>fifo_allocations</code>: какая продажа из
          какой партии и по какой цене списала товар. Все отчёты и детализация строятся SQL-запросами к этим таблицам.
        </p>
        <details className="sql">
          <summary>Главный SQL-запрос отчёта: прибыль по товарам и площадкам за период</summary>
          <pre>
            <code>{SQL_TEXTS.pnl.trim()}</code>
          </pre>
        </details>
        <details className="sql">
          <summary>
            Результат этого запроса за выбранный период: {report.rows.length} {plural(report.rows.length, ['строка', 'строки', 'строк'])}
          </summary>
          <div className="table-wrap">
            <table className="table table--mini">
              <thead>
                <tr>
                  <th>product</th>
                  <th>marketplace</th>
                  <th className="r">revenue</th>
                  <th className="r">cogs</th>
                  <th className="r">expenses</th>
                  <th className="r">profit</th>
                  <th className="r">margin_pct</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={`${r.product_id}-${r.marketplace}`}>
                    <td>{r.product_name}</td>
                    <td>{r.marketplace_name}</td>
                    <td className="r">{formatRub(r.revenue)}</td>
                    <td className="r">{formatRub(r.cogs)}</td>
                    <td className="r">{formatRub(r.expenses)}</td>
                    <td className="r">{formatRub(r.profit)}</td>
                    <td className="r">
                      <Pct value={r.margin_pct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  );
}
