-- Схема ядра учёта: товары, поступления (партии), продажи, расходы, FIFO, загрузки из API.
-- Диалект SQLite (прототип работает на SQLite в браузере через sql.js).
-- В рабочей системе — PostgreSQL: типы переносятся 1:1 (INTEGER → bigint, TEXT-даты → date, JSON → jsonb).
--
-- Соглашения:
--   * деньги — INTEGER в копейках, чтобы не было ошибок округления float;
--   * даты — ISO 'YYYY-MM-DD';
--   * external_id — идентификатор записи в системе-источнике (номер отправления Ozon, srid WB,
--     номер документа поступления). По паре (источник, external_id) повторная загрузка
--     не создаёт дублей, а обновляет запись.

PRAGMA foreign_keys = ON;

-- ───────────── Справочники ─────────────

CREATE TABLE products (
  id    INTEGER PRIMARY KEY,
  sku   TEXT NOT NULL UNIQUE,              -- внутренний артикул компании
  name  TEXT NOT NULL
);

CREATE TABLE marketplaces (
  code  TEXT PRIMARY KEY,                  -- 'ozon', 'wb'
  name  TEXT NOT NULL
);

-- Один товар — разные идентификаторы на площадках (Ozon: sku/offer_id, WB: nmID).
-- По этой таблице загрузчик находит наш товар в данных маркетплейса.
CREATE TABLE marketplace_offers (
  id           INTEGER PRIMARY KEY,
  product_id   INTEGER NOT NULL REFERENCES products(id),
  marketplace  TEXT    NOT NULL REFERENCES marketplaces(code),
  external_id  TEXT    NOT NULL,           -- Ozon sku / WB nmID
  UNIQUE (marketplace, external_id)
);

CREATE TABLE expense_categories (
  code  TEXT PRIMARY KEY,                  -- commission, logistics, ads, storage, penalty, other
  name  TEXT NOT NULL
);

-- ───────────── Операции ─────────────

-- Поступление: строка = партия товара со своей ценой закупки = слой FIFO.
CREATE TABLE receipts (
  id            INTEGER PRIMARY KEY,
  receipt_date  TEXT    NOT NULL CHECK (receipt_date = date(receipt_date)),
  product_id    INTEGER NOT NULL REFERENCES products(id),
  qty           INTEGER NOT NULL CHECK (qty > 0),
  unit_cost     INTEGER NOT NULL CHECK (unit_cost >= 0),  -- копейки за единицу
  external_id   TEXT,                                     -- номер документа поступления
  source        TEXT    NOT NULL                          -- seed | manual | 1c
);
CREATE INDEX receipts_product_date ON receipts(product_id, receipt_date, id);

-- Продажа: строка отправления/заказа маркетплейса (или ручной ввод).
CREATE TABLE sales (
  id           INTEGER PRIMARY KEY,
  sale_date    TEXT    NOT NULL CHECK (sale_date = date(sale_date)),
  marketplace  TEXT    NOT NULL REFERENCES marketplaces(code),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty          INTEGER NOT NULL CHECK (qty > 0),
  unit_price   INTEGER NOT NULL CHECK (unit_price >= 0),  -- копейки, цена продажи за единицу
  external_id  TEXT    NOT NULL,                          -- номер отправления / srid / id ручного ввода
  source       TEXT    NOT NULL,                          -- ozon_api | wb_api | manual
  UNIQUE (marketplace, external_id)
);
CREATE INDEX sales_date ON sales(sale_date);
CREATE INDEX sales_product_date ON sales(product_id, sale_date, id);

-- Возврат покупателя. В схеме заложен, в расчёт прототипа пока не входит (см. README, «Ограничения»).
CREATE TABLE sale_returns (
  id           INTEGER PRIMARY KEY,
  return_date  TEXT    NOT NULL,
  sale_id      INTEGER NOT NULL REFERENCES sales(id),
  qty          INTEGER NOT NULL CHECK (qty > 0),
  restock      INTEGER NOT NULL DEFAULT 1,               -- 1 — товар вернулся в продаваемый остаток
  external_id  TEXT,
  source       TEXT    NOT NULL
);

-- Расход: финансовая операция маркетплейса (комиссия, логистика, реклама, хранение, штраф)
-- или прочий расход. sale_id заполнен, если расход относится к конкретной продаже.
CREATE TABLE expenses (
  id            INTEGER PRIMARY KEY,
  expense_date  TEXT    NOT NULL CHECK (expense_date = date(expense_date)),
  marketplace   TEXT    REFERENCES marketplaces(code),
  product_id    INTEGER REFERENCES products(id),
  sale_id       INTEGER REFERENCES sales(id) ON DELETE CASCADE,
  category      TEXT    NOT NULL REFERENCES expense_categories(code),
  amount        INTEGER NOT NULL,                         -- копейки, расход — положительное число
  external_id   TEXT    NOT NULL,                         -- id операции в отчёте маркетплейса
  source        TEXT    NOT NULL,
  UNIQUE (source, external_id)
);
CREATE INDEX expenses_date ON expenses(expense_date);
CREATE INDEX expenses_sale ON expenses(sale_id);

-- ───────────── Результат расчёта FIFO ─────────────
-- Какая продажа из какой партии списана и по какой цене. Таблицу пишет только сервис расчёта:
-- при любом изменении поступлений или продаж товара она пересчитывается.
CREATE TABLE fifo_allocations (
  sale_id     INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  receipt_id  INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  qty         INTEGER NOT NULL CHECK (qty > 0),
  unit_cost   INTEGER NOT NULL,                           -- копейки, цена партии
  PRIMARY KEY (sale_id, receipt_id)
);
CREATE INDEX fifo_allocations_receipt ON fifo_allocations(receipt_id);

-- Продажи, которым не хватило остатка: поступление не заведено или продажа ошибочная.
-- Себестоимость такой продажи неполная, интерфейс показывает предупреждение.
CREATE TABLE fifo_shortages (
  sale_id  INTEGER PRIMARY KEY REFERENCES sales(id) ON DELETE CASCADE,
  qty      INTEGER NOT NULL CHECK (qty > 0)
);

-- ───────────── Загрузки из API маркетплейсов ─────────────

-- Один запуск загрузки: какой метод, за какой период, сколько записей пришло и что с ними стало.
CREATE TABLE import_batches (
  id              INTEGER PRIMARY KEY,
  marketplace     TEXT    NOT NULL REFERENCES marketplaces(code),
  label           TEXT    NOT NULL,
  period_from     TEXT,
  period_to       TEXT,
  loaded_at       TEXT    NOT NULL,
  rows_received   INTEGER NOT NULL DEFAULT 0,
  rows_inserted   INTEGER NOT NULL DEFAULT 0,
  rows_updated    INTEGER NOT NULL DEFAULT 0,
  rows_unchanged  INTEGER NOT NULL DEFAULT 0,
  rows_unmapped   INTEGER NOT NULL DEFAULT 0              -- товар не найден в marketplace_offers
);

-- Сырые записи ответа API как есть: можно перепровести без повторного запроса и разобрать спор.
CREATE TABLE raw_records (
  id            INTEGER PRIMARY KEY,
  batch_id      INTEGER NOT NULL REFERENCES import_batches(id),
  entity        TEXT    NOT NULL,                         -- posting_line, transaction, sale, finance
  external_id   TEXT    NOT NULL,
  payload       TEXT    NOT NULL,                         -- JSON
  payload_hash  TEXT    NOT NULL,
  outcome       TEXT    NOT NULL                          -- inserted | updated | unchanged | unmapped | skipped
);

-- Журнал изменений задним числом: что поменялось при повторной загрузке.
CREATE TABLE change_log (
  id          INTEGER PRIMARY KEY,
  batch_id    INTEGER REFERENCES import_batches(id),
  entity      TEXT    NOT NULL,                           -- sales | expenses
  entity_id   INTEGER NOT NULL,
  field       TEXT    NOT NULL,
  old_value   TEXT,
  new_value   TEXT
);
