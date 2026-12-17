// Консольный отчёт: тот же расчёт, что в интерфейсе, без браузера.
// Запуск: npm run report                          — весь период тестовых данных
//         npm run report -- 2026-12-05 2026-12-05 — за период (даты включительно)
// Node ≥ 22.18 запускает TypeScript напрямую (type stripping), сборка не нужна.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { Ledger, type SeedData, type SqlTexts } from '../src/core/ledger.ts';
import { formatDate, formatPct, formatQty, formatRub } from '../src/core/money.ts';
import { buildReport } from '../src/core/report.ts';
import type { Totals } from '../src/core/summary.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const text = (p: string) => readFileSync(join(root, p), 'utf8');
const json = (p: string) => JSON.parse(text(p));

const sql: SqlTexts = {
  schema: text('sql/schema.sql'),
  pnl: text('sql/report_pnl.sql'),
  stock: text('sql/report_stock.sql'),
  movement: text('sql/report_movement.sql'),
  detailSales: text('sql/detail_sales.sql'),
  detailAllocations: text('sql/detail_allocations.sql'),
  detailExpenses: text('sql/detail_expenses.sql'),
};
const seed: SeedData = {
  products: json('data/products.json'),
  receipts: json('data/receipts.json'),
  feeds: { ozon: json('data/mock-api/ozon.json'), wb: json('data/mock-api/wb.json'), wbRecalc: json('data/mock-api/wb-recalc.json') },
};

const ledger = new Ledger(await initSqlJs(), sql, seed);
const [from, to] = process.argv.slice(2);
const range = ledger.dateRange();
const period = { from: from ?? range.from, to: to ?? from ?? range.to };
const r = buildReport(ledger, period);

const pad = (s: string, n: number) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
const lpad = (s: string, n: number) => (s.length >= n ? s : ' '.repeat(n - s.length) + s);
const plain = (s: string) => s.replace(/\u00a0/g, ' ');
const row = (name: string, t: Totals) =>
  pad(name, 22) +
  [t.revenue, t.cogs, t.expenses, t.profit].map((v) => lpad(plain(formatRub(v)), 12)).join('') +
  lpad(plain(formatPct(t.margin)), 10);
const head = pad('', 22) + ['Выручка', 'Себест.', 'Расходы', 'Прибыль'].map((h) => lpad(h, 12)).join('') + lpad('Маржа', 10);

console.log(`\nУправленческий отчёт за ${formatDate(period.from)} – ${formatDate(period.to)}\n`);
console.log(head);
console.log(row('ИТОГО', r.totals));
console.log('\nПо товарам');
for (const g of r.byProduct) console.log(row(g.name, g.totals));
console.log('\nПо площадкам');
for (const g of r.byMarketplace) console.log(row(g.name, g.totals));
console.log('\nТовар × площадка (строки SQL-запроса sql/report_pnl.sql)');
for (const x of r.rows) {
  console.log(
    row(`${x.product_name} · ${x.marketplace_name}`, {
      ...r.totals,
      revenue: x.revenue,
      cogs: x.cogs,
      expenses: x.expenses,
      profit: x.profit,
      margin: x.margin_pct,
    }),
  );
}
console.log(
  `\nРасходы маркетплейсов: комиссия ${plain(formatRub(r.totals.commission))}, логистика ${plain(formatRub(r.totals.logistics))}, реклама ${plain(formatRub(r.totals.ads))}` +
    (r.totals.other ? `, прочее ${plain(formatRub(r.totals.other))}` : ''),
);
console.log(`\nОстатки на ${formatDate(period.to)}: ${plain(formatRub(r.stock.value))} (${plain(formatQty(r.stock.qty))})`);
for (const p of r.stock.byProduct.filter((x) => x.qty > 0)) {
  const lots = p.lots.filter((l) => l.qty_left > 0).map((l) => `${l.doc ?? l.receipt_id}: ${l.qty_left} × ${plain(formatRub(l.unit_cost))}`);
  console.log(`  ${pad(p.name, 10)} ${lpad(plain(formatRub(p.value)), 10)}   ${lots.join('; ')}`);
}
console.log(`\nСверка движения товара: ${r.movementCheck.ok ? 'сходится' : r.movementCheck.problems.join('; ')}`);
console.log('\nКоротко:');
for (const i of r.insights) console.log(`  • ${plain(i.text)}`);
console.log('');
ledger.close();
