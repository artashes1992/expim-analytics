// Учётное ядро прототипа: SQLite-база (sql.js), загрузка данных, пересчёт FIFO и отчёты.
//
// Как устроено:
//   1. База создаётся по sql/schema.sql.
//   2. Загружаются справочники и тестовые поступления, затем «ответы API» Ozon и WB через адаптеры.
//   3. Проигрывается журнал событий пользователя (добавленные поступления, продажи, повторные загрузки).
//   4. FIFO пересчитывается по всем поступлениям и продажам, результат пишется в fifo_allocations.
//   5. Отчёты читаются SQL-запросами из папки sql/.
// Любое изменение данных = новое событие в журнале → база собирается заново. Для прототипа
// это мгновенно; в рабочей системе пересчитывается только затронутый товар с даты изменения.

import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import { EXPENSE_CATEGORIES, MARKETPLACES, type ExpenseCategory, type Marketplace, type Period } from './domain.ts';
import { allocateFifo, type FifoResult } from './fifo.ts';
import { parseOzon, type OzonPayload } from './integrations/ozon.ts';
import type { MarketplaceFeed } from './integrations/types.ts';
import { parseWb, type WbPayload } from './integrations/wb.ts';
import { formatDate, rubToKop } from './money.ts';

// ───────────── Входные данные ─────────────

export interface SqlTexts {
  schema: string;
  pnl: string;
  stock: string;
  movement: string;
  detailSales: string;
  detailAllocations: string;
  detailExpenses: string;
}

export interface ProductsFile {
  products: { sku: string; name: string; offers: { marketplace: Marketplace; external_id: string }[] }[];
}

export interface ReceiptsFile {
  receipts: { doc: string; date: string; sku: string; qty: number; unit_cost: number }[];
}

export interface SeedData {
  products: ProductsFile;
  receipts: ReceiptsFile;
  feeds: { ozon: OzonPayload; wb: WbPayload; wbRecalc: WbPayload };
}

/** Какие выгрузки API умеет «повторять» интерфейс. */
export type FeedKey = 'ozon' | 'wb' | 'wbRecalc';

export const FEED_LABELS: Record<FeedKey, string> = {
  ozon: 'Ozon: отправления и финансовые операции',
  wb: 'WB: отчёт о продажах и удержаниях',
  wbRecalc: 'WB: повторная выгрузка с пересчётом логистики за 06.12',
};

/** Событие журнала. Всё, что пользователь меняет в прототипе, хранится как список событий. */
export type LedgerEvent =
  | { kind: 'product'; id: string; sku: string; name: string }
  | { kind: 'receipt'; id: string; date: string; productId: number; qty: number; unitCost: number }
  | {
      kind: 'sale';
      id: string;
      date: string;
      marketplace: Marketplace;
      productId: number;
      qty: number;
      unitPrice: number;
      expenses: { category: ExpenseCategory; amount: number }[];
    }
  | { kind: 'import'; id: string; feed: FeedKey; at: string };

// ───────────── Строки отчётов ─────────────

export interface PnlRow {
  product_id: number | null;
  product_name: string;
  marketplace: string | null;
  marketplace_name: string;
  orders: number;
  qty_sold: number;
  revenue: number;
  cogs: number;
  commission: number;
  logistics: number;
  ads: number;
  other: number;
  expenses: number;
  profit: number;
  margin_pct: number | null;
}

export interface StockLot {
  receipt_id: number;
  receipt_date: string;
  doc: string | null;
  product_id: number;
  product_name: string;
  qty_received: number;
  unit_cost: number;
  qty_left: number;
  value_left: number;
}

export interface MovementRow {
  product_id: number;
  product_name: string;
  opening_qty: number;
  opening_value: number;
  purchased_qty: number;
  purchased_value: number;
  sold_qty: number;
  sold_cost: number;
  closing_qty: number;
  closing_value: number;
}

export interface SaleDetail {
  id: number;
  sale_date: string;
  marketplace: Marketplace;
  marketplace_name: string;
  product_id: number;
  product_name: string;
  qty: number;
  unit_price: number;
  revenue: number;
  cogs: number;
  expenses: number;
  shortage_qty: number;
  external_id: string;
  source: string;
}

export interface AllocationDetail {
  sale_id: number;
  receipt_id: number;
  receipt_date: string;
  receipt_doc: string | null;
  qty: number;
  unit_cost: number;
  cost: number;
}

export interface ExpenseDetail {
  id: number;
  period_date: string;
  expense_date: string;
  marketplace: Marketplace | null;
  product_id: number | null;
  product_name: string | null;
  category: ExpenseCategory;
  category_name: string;
  amount: number;
  sale_id: number | null;
  external_id: string;
  source: string;
}

export interface DetailFilter extends Period {
  productId?: number | null;
  marketplace?: Marketplace | null;
  category?: ExpenseCategory | null;
}

export interface ReceiptRow {
  id: number;
  receipt_date: string;
  product_id: number;
  product_name: string;
  qty: number;
  unit_cost: number;
  external_id: string | null;
  source: string;
}

export interface ImportBatchRow {
  id: number;
  marketplace: Marketplace;
  label: string;
  period_from: string | null;
  period_to: string | null;
  loaded_at: string;
  rows_received: number;
  rows_inserted: number;
  rows_updated: number;
  rows_unchanged: number;
  rows_unmapped: number;
}

export interface ChangeRow {
  id: number;
  batch_id: number;
  label: string;
  entity: 'sales' | 'expenses';
  entity_id: number;
  field: string;
  old_value: string | null;
  new_value: string | null;
  description: string;
}

export interface ShortageRow {
  sale_id: number;
  sale_date: string;
  marketplace: Marketplace;
  product_name: string;
  qty: number;
  shortage_qty: number;
}

// ───────────── Вспомогательное ─────────────

type Params = Record<string, SqlValue>;

function all<T>(db: Database, sql: string, params: Params = {}): T[] {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    return rows;
  } finally {
    stmt.free();
  }
}

function run(db: Database, sql: string, params: Params = {}): void {
  db.run(sql, params);
}

function lastId(db: Database): number {
  return Number(db.exec('SELECT last_insert_rowid()')[0].values[0][0]);
}

/** FNV-1a: короткий хеш содержимого записи, чтобы видеть, менялась ли она. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const SEED_LOADED_AT = '2026-12-08 06:00';

// ───────────── Ledger ─────────────

export class Ledger {
  readonly db: Database;
  readonly fifo: FifoResult;
  private readonly sql: SqlTexts;
  private readonly seed: SeedData;

  constructor(SQL: SqlJsStatic, sql: SqlTexts, seed: SeedData, events: readonly LedgerEvent[] = []) {
    this.sql = sql;
    this.seed = seed;
    this.db = new SQL.Database();
    this.db.run(sql.schema);
    this.loadDictionaries();
    this.loadSeed();
    for (const e of events) this.apply(e);
    this.fifo = this.recalcFifo();
  }

  close(): void {
    this.db.close();
  }

  // ───── Загрузка ─────

  private loadDictionaries(): void {
    for (const m of MARKETPLACES) run(this.db, 'INSERT INTO marketplaces(code, name) VALUES (:c, :n)', { ':c': m.code, ':n': m.name });
    for (const c of EXPENSE_CATEGORIES) run(this.db, 'INSERT INTO expense_categories(code, name) VALUES (:c, :n)', { ':c': c.code, ':n': c.name });
    for (const p of this.seed.products.products) {
      run(this.db, 'INSERT INTO products(sku, name) VALUES (:sku, :name)', { ':sku': p.sku, ':name': p.name });
      const productId = lastId(this.db);
      for (const o of p.offers) {
        run(this.db, 'INSERT INTO marketplace_offers(product_id, marketplace, external_id) VALUES (:p, :m, :e)', {
          ':p': productId,
          ':m': o.marketplace,
          ':e': o.external_id,
        });
      }
    }
  }

  private loadSeed(): void {
    for (const r of this.seed.receipts.receipts) {
      const productId = this.productIdBySku(r.sku);
      run(
        this.db,
        `INSERT INTO receipts(receipt_date, product_id, qty, unit_cost, external_id, source)
         VALUES (:d, :p, :q, :c, :doc, 'seed')`,
        { ':d': r.date, ':p': productId, ':q': r.qty, ':c': rubToKop(r.unit_cost), ':doc': r.doc },
      );
    }
    this.importFeed(this.feed('ozon'), SEED_LOADED_AT);
    this.importFeed(this.feed('wb'), SEED_LOADED_AT);
  }

  private feed(key: FeedKey): MarketplaceFeed {
    const f = this.seed.feeds;
    if (key === 'ozon') return parseOzon(f.ozon, FEED_LABELS.ozon);
    if (key === 'wb') return parseWb(f.wb, FEED_LABELS.wb);
    return parseWb(f.wbRecalc, FEED_LABELS.wbRecalc);
  }

  private productIdBySku(sku: string): number {
    const rows = all<{ id: number }>(this.db, 'SELECT id FROM products WHERE sku = :sku', { ':sku': sku });
    if (!rows.length) throw new Error(`Товар ${sku} не найден в справочнике`);
    return rows[0].id;
  }

  private apply(e: LedgerEvent): void {
    switch (e.kind) {
      case 'product':
        run(this.db, 'INSERT INTO products(sku, name) VALUES (:sku, :name)', { ':sku': e.sku, ':name': e.name });
        return;
      case 'receipt':
        run(
          this.db,
          `INSERT INTO receipts(receipt_date, product_id, qty, unit_cost, external_id, source)
           VALUES (:d, :p, :q, :c, :ext, 'manual')`,
          { ':d': e.date, ':p': e.productId, ':q': e.qty, ':c': e.unitCost, ':ext': e.id },
        );
        return;
      case 'sale': {
        run(
          this.db,
          `INSERT INTO sales(sale_date, marketplace, product_id, qty, unit_price, external_id, source)
           VALUES (:d, :m, :p, :q, :price, :ext, 'manual')`,
          { ':d': e.date, ':m': e.marketplace, ':p': e.productId, ':q': e.qty, ':price': e.unitPrice, ':ext': e.id },
        );
        const saleId = lastId(this.db);
        for (const x of e.expenses) {
          if (x.amount === 0) continue;
          run(
            this.db,
            `INSERT INTO expenses(expense_date, marketplace, product_id, sale_id, category, amount, external_id, source)
             VALUES (:d, :m, :p, :s, :c, :a, :ext, 'manual')`,
            { ':d': e.date, ':m': e.marketplace, ':p': e.productId, ':s': saleId, ':c': x.category, ':a': x.amount, ':ext': `${e.id}:${x.category}` },
          );
        }
        return;
      }
      case 'import':
        this.importFeed(this.feed(e.feed), e.at);
        return;
    }
  }

  /**
   * Идемпотентная загрузка выгрузки маркетплейса.
   * Ключ записи — (маркетплейс, external_id). Новая запись вставляется, изменённая обновляется
   * с записью в change_log, совпадающая пропускается. Товар ищется по marketplace_offers;
   * если id площадки неизвестен, запись помечается unmapped и не попадает в отчёты.
   */
  importFeed(feed: MarketplaceFeed, loadedAt: string): ImportBatchRow {
    const db = this.db;
    run(
      db,
      `INSERT INTO import_batches(marketplace, label, period_from, period_to, loaded_at)
       VALUES (:m, :l, :f, :t, :at)`,
      { ':m': feed.marketplace, ':l': feed.label, ':f': feed.periodFrom, ':t': feed.periodTo, ':at': loadedAt },
    );
    const batchId = lastId(db);
    const counts = { received: 0, inserted: 0, updated: 0, unchanged: 0, unmapped: 0 };

    const offers = new Map(
      all<{ external_id: string; product_id: number }>(db, 'SELECT external_id, product_id FROM marketplace_offers WHERE marketplace = :m', {
        ':m': feed.marketplace,
      }).map((o) => [o.external_id, o.product_id]),
    );

    const saveRaw = (entity: string, externalId: string, raw: unknown, outcome: string) => {
      const payload = JSON.stringify(raw);
      run(
        db,
        `INSERT INTO raw_records(batch_id, entity, external_id, payload, payload_hash, outcome)
         VALUES (:b, :e, :x, :p, :h, :o)`,
        { ':b': batchId, ':e': entity, ':x': externalId, ':p': payload, ':h': hash(payload), ':o': outcome },
      );
    };

    const logChanges = (entity: 'sales' | 'expenses', id: number, before: Record<string, SqlValue>, after: Record<string, SqlValue>): boolean => {
      let changed = false;
      for (const field of Object.keys(after)) {
        if (before[field] === after[field]) continue;
        changed = true;
        run(
          db,
          `INSERT INTO change_log(batch_id, entity, entity_id, field, old_value, new_value)
           VALUES (:b, :e, :id, :f, :o, :n)`,
          { ':b': batchId, ':e': entity, ':id': id, ':f': field, ':o': String(before[field]), ':n': String(after[field]) },
        );
      }
      return changed;
    };

    for (const skipped of feed.skipped) saveRaw('skipped', skipped.externalId, skipped, 'skipped');

    for (const s of feed.sales) {
      counts.received++;
      const productId = offers.get(s.offerExternalId);
      if (productId === undefined) {
        counts.unmapped++;
        saveRaw('sale', s.externalId, s.raw, 'unmapped');
        continue;
      }
      const values = { sale_date: s.date, product_id: productId, qty: s.qty, unit_price: s.unitPrice };
      const existing = all<{ id: number; sale_date: string; product_id: number; qty: number; unit_price: number }>(
        db,
        'SELECT id, sale_date, product_id, qty, unit_price FROM sales WHERE marketplace = :m AND external_id = :x',
        { ':m': feed.marketplace, ':x': s.externalId },
      )[0];
      let outcome: string;
      if (!existing) {
        run(
          db,
          `INSERT INTO sales(sale_date, marketplace, product_id, qty, unit_price, external_id, source)
           VALUES (:d, :m, :p, :q, :price, :x, :src)`,
          { ':d': s.date, ':m': feed.marketplace, ':p': productId, ':q': s.qty, ':price': s.unitPrice, ':x': s.externalId, ':src': feed.source },
        );
        counts.inserted++;
        outcome = 'inserted';
      } else if (logChanges('sales', existing.id, existing, values)) {
        run(db, 'UPDATE sales SET sale_date = :d, product_id = :p, qty = :q, unit_price = :price WHERE id = :id', {
          ':d': s.date,
          ':p': productId,
          ':q': s.qty,
          ':price': s.unitPrice,
          ':id': existing.id,
        });
        counts.updated++;
        outcome = 'updated';
      } else {
        counts.unchanged++;
        outcome = 'unchanged';
      }
      saveRaw('sale', s.externalId, s.raw, outcome);
    }

    for (const x of feed.expenses) {
      counts.received++;
      const productId = x.offerExternalId === null ? null : offers.get(x.offerExternalId);
      if (productId === undefined) {
        counts.unmapped++;
        saveRaw('expense', x.externalId, x.raw, 'unmapped');
        continue;
      }
      const saleId =
        x.saleExternalId === null
          ? null
          : (all<{ id: number }>(db, 'SELECT id FROM sales WHERE marketplace = :m AND external_id = :x', {
              ':m': feed.marketplace,
              ':x': x.saleExternalId,
            })[0]?.id ?? null);
      const values = { expense_date: x.date, product_id: productId, sale_id: saleId, category: x.category, amount: x.amount };
      const existing = all<{ id: number; expense_date: string; product_id: number | null; sale_id: number | null; category: string; amount: number }>(
        db,
        'SELECT id, expense_date, product_id, sale_id, category, amount FROM expenses WHERE source = :src AND external_id = :x',
        { ':src': feed.source, ':x': x.externalId },
      )[0];
      let outcome: string;
      if (!existing) {
        run(
          db,
          `INSERT INTO expenses(expense_date, marketplace, product_id, sale_id, category, amount, external_id, source)
           VALUES (:d, :m, :p, :s, :c, :a, :x, :src)`,
          {
            ':d': x.date,
            ':m': feed.marketplace,
            ':p': productId,
            ':s': saleId,
            ':c': x.category,
            ':a': x.amount,
            ':x': x.externalId,
            ':src': feed.source,
          },
        );
        counts.inserted++;
        outcome = 'inserted';
      } else if (logChanges('expenses', existing.id, existing, values)) {
        run(
          db,
          `UPDATE expenses SET expense_date = :d, product_id = :p, sale_id = :s, category = :c, amount = :a WHERE id = :id`,
          { ':d': x.date, ':p': productId, ':s': saleId, ':c': x.category, ':a': x.amount, ':id': existing.id },
        );
        counts.updated++;
        outcome = 'updated';
      } else {
        counts.unchanged++;
        outcome = 'unchanged';
      }
      saveRaw('expense', x.externalId, x.raw, outcome);
    }

    run(
      db,
      `UPDATE import_batches SET rows_received = :r, rows_inserted = :i, rows_updated = :u, rows_unchanged = :n, rows_unmapped = :x
       WHERE id = :id`,
      { ':r': counts.received, ':i': counts.inserted, ':u': counts.updated, ':n': counts.unchanged, ':x': counts.unmapped, ':id': batchId },
    );
    return this.batches().find((b) => b.id === batchId)!;
  }

  /** Полный пересчёт FIFO: читает партии и продажи, перезаписывает fifo_allocations и fifo_shortages. */
  private recalcFifo(): FifoResult {
    const receipts = all<{ id: number; product_id: number; receipt_date: string; qty: number; unit_cost: number }>(
      this.db,
      'SELECT id, product_id, receipt_date, qty, unit_cost FROM receipts',
    ).map((r) => ({ id: r.id, productId: r.product_id, date: r.receipt_date, qty: r.qty, unitCost: r.unit_cost }));
    const sales = all<{ id: number; product_id: number; sale_date: string; qty: number }>(this.db, 'SELECT id, product_id, sale_date, qty FROM sales').map((s) => ({
      id: s.id,
      productId: s.product_id,
      date: s.sale_date,
      qty: s.qty,
    }));
    const result = allocateFifo(receipts, sales);
    this.db.run('DELETE FROM fifo_allocations; DELETE FROM fifo_shortages;');
    for (const a of result.allocations) {
      run(this.db, 'INSERT INTO fifo_allocations(sale_id, receipt_id, qty, unit_cost) VALUES (:s, :r, :q, :c)', {
        ':s': a.saleId,
        ':r': a.receiptId,
        ':q': a.qty,
        ':c': a.unitCost,
      });
    }
    for (const s of result.shortages) run(this.db, 'INSERT INTO fifo_shortages(sale_id, qty) VALUES (:s, :q)', { ':s': s.saleId, ':q': s.qty });
    return result;
  }

  // ───── Отчёты (SQL из папки sql/) ─────

  pnl(period: Period): PnlRow[] {
    return all<PnlRow>(this.db, this.sql.pnl, { ':from': period.from, ':to': period.to });
  }

  stock(asOf: string): StockLot[] {
    return all<StockLot>(this.db, this.sql.stock, { ':as_of': asOf });
  }

  movement(period: Period): MovementRow[] {
    return all<MovementRow>(this.db, this.sql.movement, { ':from': period.from, ':to': period.to });
  }

  salesDetail(f: DetailFilter): SaleDetail[] {
    return all<SaleDetail>(this.db, this.sql.detailSales, {
      ':from': f.from,
      ':to': f.to,
      ':product_id': f.productId ?? null,
      ':marketplace': f.marketplace ?? null,
    });
  }

  allocationsDetail(f: DetailFilter): AllocationDetail[] {
    return all<AllocationDetail>(this.db, this.sql.detailAllocations, {
      ':from': f.from,
      ':to': f.to,
      ':product_id': f.productId ?? null,
      ':marketplace': f.marketplace ?? null,
    });
  }

  expensesDetail(f: DetailFilter): ExpenseDetail[] {
    return all<ExpenseDetail>(this.db, this.sql.detailExpenses, {
      ':from': f.from,
      ':to': f.to,
      ':product_id': f.productId ?? null,
      ':marketplace': f.marketplace ?? null,
      ':category': f.category ?? null,
    });
  }

  // ───── Журналы и справочники ─────

  products(): { id: number; sku: string; name: string }[] {
    return all(this.db, 'SELECT id, sku, name FROM products ORDER BY name');
  }

  receipts(period?: Period): ReceiptRow[] {
    return all<ReceiptRow>(
      this.db,
      `SELECT r.id, r.receipt_date, r.product_id, p.name AS product_name, r.qty, r.unit_cost, r.external_id, r.source
       FROM receipts r JOIN products p ON p.id = r.product_id
       WHERE r.receipt_date BETWEEN :from AND :to
       ORDER BY r.receipt_date, r.id`,
      { ':from': period?.from ?? '0000-01-01', ':to': period?.to ?? '9999-12-31' },
    );
  }

  batches(): ImportBatchRow[] {
    return all<ImportBatchRow>(this.db, 'SELECT * FROM import_batches ORDER BY id');
  }

  changes(): ChangeRow[] {
    const rows = all<Omit<ChangeRow, 'description'>>(
      this.db,
      `SELECT c.id, c.batch_id, b.label, c.entity, c.entity_id, c.field, c.old_value, c.new_value
       FROM change_log c JOIN import_batches b ON b.id = c.batch_id ORDER BY c.id`,
    );
    return rows.map((r) => ({ ...r, description: this.describeChange(r) }));
  }

  private describeChange(r: Omit<ChangeRow, 'description'>): string {
    if (r.entity === 'expenses') {
      const e = all<{ expense_date: string; category: string; marketplace: string; product_name: string | null }>(
        this.db,
        `SELECT e.expense_date, c.name AS category, m.name AS marketplace, p.name AS product_name
         FROM expenses e JOIN expense_categories c ON c.code = e.category
         LEFT JOIN marketplaces m ON m.code = e.marketplace LEFT JOIN products p ON p.id = e.product_id
         WHERE e.id = :id`,
        { ':id': r.entity_id },
      )[0];
      return e ? `${e.category}, ${e.marketplace}, ${e.product_name ?? 'без товара'}, ${formatDate(e.expense_date)}` : `расход #${r.entity_id}`;
    }
    const s = all<{ sale_date: string; marketplace: string; product_name: string }>(
      this.db,
      `SELECT s.sale_date, m.name AS marketplace, p.name AS product_name
       FROM sales s JOIN marketplaces m ON m.code = s.marketplace JOIN products p ON p.id = s.product_id WHERE s.id = :id`,
      { ':id': r.entity_id },
    )[0];
    return s ? `продажа ${s.marketplace}, ${s.product_name}, ${formatDate(s.sale_date)}` : `продажа #${r.entity_id}`;
  }

  shortages(): ShortageRow[] {
    return all<ShortageRow>(
      this.db,
      `SELECT f.sale_id, s.sale_date, s.marketplace, p.name AS product_name, s.qty, f.qty AS shortage_qty
       FROM fifo_shortages f JOIN sales s ON s.id = f.sale_id JOIN products p ON p.id = s.product_id
       ORDER BY s.sale_date, s.id`,
    );
  }

  /** Продажи без комиссии маркетплейса: признак того, что финансовые операции ещё не догрузились. */
  salesWithoutCommission(): { id: number; sale_date: string; marketplace: string; product_name: string; source: string }[] {
    return all(
      this.db,
      `SELECT s.id, s.sale_date, s.marketplace, p.name AS product_name, s.source
       FROM sales s JOIN products p ON p.id = s.product_id
       WHERE NOT EXISTS (SELECT 1 FROM expenses e WHERE e.sale_id = s.id AND e.category = 'commission')
       ORDER BY s.sale_date, s.id`,
    );
  }

  unmappedRecords(): { batch_id: number; entity: string; external_id: string; payload: string }[] {
    return all(this.db, `SELECT batch_id, entity, external_id, payload FROM raw_records WHERE outcome = 'unmapped' ORDER BY id`);
  }

  /** Первая и последняя дата операций — границы «всего периода». */
  dateRange(): Period {
    const row = all<{ min: string | null; max: string | null }>(
      this.db,
      `SELECT MIN(d) AS min, MAX(d) AS max FROM (
         SELECT receipt_date AS d FROM receipts UNION ALL SELECT sale_date FROM sales UNION ALL SELECT expense_date FROM expenses)`,
    )[0];
    return { from: row.min ?? '2026-12-01', to: row.max ?? '2026-12-01' };
  }

  /**
   * Сколько единиц товара можно продать датой `date`, не оставив без остатка уже учтённые продажи.
   * Это минимум остатка на эту дату и на даты всех более поздних продаж.
   */
  availableToSell(productId: number, date: string): number {
    const rows = all<{ d: string; delta: number }>(
      this.db,
      `SELECT receipt_date AS d, qty AS delta FROM receipts WHERE product_id = :p
       UNION ALL
       SELECT sale_date, -qty FROM sales WHERE product_id = :p`,
      { ':p': productId },
    );
    const checkpoints = new Set([date, ...rows.filter((r) => r.delta < 0 && r.d > date).map((r) => r.d)]);
    let min = Infinity;
    for (const t of checkpoints) {
      const stockAtT = rows.filter((r) => r.d <= t).reduce((sum, r) => sum + r.delta, 0);
      min = Math.min(min, stockAtT);
    }
    return Math.max(0, min === Infinity ? 0 : min);
  }
}
