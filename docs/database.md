# Структура базы данных

Схема лежит в [`sql/schema.sql`](../sql/schema.sql). В прототипе это SQLite, который работает в браузере через sql.js. Для рабочей системы предлагается PostgreSQL: типы переносятся напрямую (`INTEGER` → `bigint`, даты-строки → `date`, JSON → `jsonb`).

Соглашения:

- **Деньги хранятся целыми копейками** (`INTEGER`), а не float, поэтому суммы сходятся до копейки.
- **Даты** хранятся в формате ISO `YYYY-MM-DD`. Корректность даты проверяет `CHECK (d = date(d))`.
- **`external_id`** — идентификатор записи в источнике: номер отправления, id финансовой операции, номер документа. Уникальная пара (источник, `external_id`) защищает от дублей при повторной загрузке.
- **Первичные таблицы** заполняют загрузчики и пользователь. **Производные** (`fifo_allocations`, `fifo_shortages`) пишет только сервис расчёта.

## ER-диаграмма

```mermaid
erDiagram
  products ||--o{ marketplace_offers : "id на площадках"
  marketplaces ||--o{ marketplace_offers : "площадка"
  products ||--o{ receipts : "партии"
  products ||--o{ sales : "продан"
  marketplaces ||--o{ sales : "площадка"
  sales ||--o{ expenses : "расходы по продаже"
  expense_categories ||--o{ expenses : "статья"
  marketplaces |o--o{ expenses : "площадка"
  products |o--o{ expenses : "товар"
  sales ||--o{ sale_returns : "возвраты"
  sales ||--o{ fifo_allocations : "списано"
  receipts ||--o{ fifo_allocations : "из партии"
  sales ||--o| fifo_shortages : "не хватило"
  marketplaces ||--o{ import_batches : "загрузки"
  import_batches ||--o{ raw_records : "сырые ответы"
  import_batches ||--o{ change_log : "изменения"

  products {
    int id PK
    text sku UK "внутренний артикул"
    text name
  }
  marketplaces {
    text code PK "ozon, wb"
    text name
  }
  marketplace_offers {
    int id PK
    int product_id FK
    text marketplace FK
    text external_id "Ozon sku, WB nmID"
  }
  receipts {
    int id PK
    text receipt_date
    int product_id FK
    int qty
    int unit_cost "копейки"
    text external_id "номер документа"
    text source
  }
  sales {
    int id PK
    text sale_date
    text marketplace FK
    int product_id FK
    int qty
    int unit_price "копейки"
    text external_id "номер отправления"
    text source
  }
  expenses {
    int id PK
    text expense_date
    text marketplace FK
    int product_id FK
    int sale_id FK
    text category FK
    int amount "копейки"
    text external_id "id операции"
    text source
  }
  expense_categories {
    text code PK
    text name
  }
  sale_returns {
    int id PK
    text return_date
    int sale_id FK
    int qty
    int restock
  }
  fifo_allocations {
    int sale_id PK,FK
    int receipt_id PK,FK
    int qty
    int unit_cost "цена партии"
  }
  fifo_shortages {
    int sale_id PK,FK
    int qty
  }
  import_batches {
    int id PK
    text marketplace FK
    text label
    text loaded_at
    int rows_received
    int rows_inserted
    int rows_updated
    int rows_unchanged
    int rows_unmapped
  }
  raw_records {
    int id PK
    int batch_id FK
    text entity
    text external_id
    text payload "JSON как пришёл"
    text payload_hash
    text outcome
  }
  change_log {
    int id PK
    int batch_id FK
    text entity
    int entity_id
    text field
    text old_value
    text new_value
  }
```

## Таблицы

| Таблица              | Тип                  | Назначение                                                                                                                      | Ключи и ограничения                                                                                |
| -------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `products`           | справочник           | Товар компании                                                                                                                  | `sku` уникален                                                                                     |
| `marketplaces`       | справочник           | Площадки                                                                                                                        | `code` — PK                                                                                        |
| `marketplace_offers` | справочник           | Соответствие id товара на площадке нашему товару. Один товар — разные id на Ozon и WB                                           | `UNIQUE (marketplace, external_id)`                                                                |
| `expense_categories` | справочник           | Статьи расходов: комиссия, логистика, реклама, хранение, штрафы, прочее                                                         |                                                                                                    |
| `receipts`           | первичная            | Поступление = партия = слой FIFO со своей ценой закупки                                                                         | `qty > 0`, `unit_cost >= 0`; индекс `(product_id, receipt_date, id)` задаёт порядок FIFO          |
| `sales`              | первичная            | Продажа (строка отправления маркетплейса или ручной ввод)                                                                       | `UNIQUE (marketplace, external_id)` — повторная загрузка не дублирует                              |
| `expenses`           | первичная            | Расход маркетплейса или прочий. Если известна продажа, заполнен `sale_id`                                                        | `UNIQUE (source, external_id)`; удаление продажи удаляет её расходы                                |
| `sale_returns`       | первичная            | Возврат покупателя. Заложен в схему, в расчёт прототипа не входит                                                               |                                                                                                    |
| `fifo_allocations`   | производная          | Из какой партии, сколько и по какой цене списано в продажу. Это себестоимость и основа детализации                              | PK `(sale_id, receipt_id)`                                                                         |
| `fifo_shortages`     | производная          | Продажи, которым не хватило остатка. Себестоимость у них неполная, интерфейс это показывает                                     | PK `sale_id`                                                                                       |
| `import_batches`     | журнал загрузок      | Один запуск загрузки: сколько записей пришло, вставлено, обновлено, без изменений, не сопоставлено                              |                                                                                                    |
| `raw_records`        | журнал загрузок      | Сырые записи ответа API с хешем и результатом обработки (`inserted`, `updated`, `unchanged`, `unmapped`, `skipped`)             |                                                                                                    |
| `change_log`         | журнал загрузок      | Что поменялось при повторной загрузке: поле, старое и новое значение                                                            |                                                                                                    |

## Как связаны поступления, товары, продажи и финансы

1. **Товар и площадка.** Продажа из API приходит с id товара на площадке. Через `marketplace_offers` находится `products.id`. Если соответствия нет, запись не теряется: она попадает в `raw_records` с результатом `unmapped` и видна на вкладке «Контроль данных».
2. **Поступление → продажа (FIFO).** По каждому товару партии сортируются по дате и id, продажи — по дате и id. В один день поступление идёт раньше продажи. Каждая продажа списывается из самых ранних партий с остатком. Результат — строки `fifo_allocations` (`sale_id`, `receipt_id`, `qty`, `unit_cost`). Если остатка не хватило, нехватка пишется в `fifo_shortages`, склад в минус не уходит.
3. **Продажа → расходы.** Комиссия, логистика и реклама по продаже ссылаются на неё через `expenses.sale_id` и относятся на дату продажи. Расходы без продажи (хранение, подписка, штраф) имеют свою дату и могут быть без товара. Отчёт тогда покажет их в строке «Без товара».
4. **Показатели:**
   - выручка = Σ `sales.qty × unit_price`;
   - себестоимость = Σ `fifo_allocations.qty × unit_cost` по продажам периода;
   - расходы = Σ `expenses.amount`;
   - прибыль = выручка − себестоимость − расходы;
   - маржа = прибыль / выручка;
   - остаток = поступило в партии − списано из неё до даты; стоимость остатка — по цене партии.

## SQL-запросы для отчётности

| Файл                                                              | Что считает                                                                                       | Параметры                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------- |
| [`report_pnl.sql`](../sql/report_pnl.sql)                         | Главный отчёт: выручка, себестоимость, расходы по статьям, прибыль, маржа по паре товар × площадка | `:from`, `:to`                    |
| [`report_stock.sql`](../sql/report_stock.sql)                     | Остатки по партиям и их стоимость на дату                                                         | `:as_of`                          |
| [`report_movement.sql`](../sql/report_movement.sql)               | Движение товара: остаток на начало + закуплено − списано = остаток на конец (встроенная сверка)   | `:from`, `:to`                    |
| [`detail_sales.sql`](../sql/detail_sales.sql)                     | Детализация: продажи с выручкой, себестоимостью, расходами и прибылью по каждой                   | период, товар, площадка           |
| [`detail_allocations.sql`](../sql/detail_allocations.sql)         | Детализация себестоимости: из каких партий списана каждая продажа                                  | период, товар, площадка           |
| [`detail_expenses.sql`](../sql/detail_expenses.sql)               | Детализация расходов по операциям                                                                  | период, товар, площадка, статья   |

Все суммы и разрезы интерфейса берутся из этих запросов. Итоги и группировки по товарам и площадкам — свёртка строк `report_pnl.sql` в TypeScript (`src/core/summary.ts`). Панель детализации проверяет себя: сумма её строк сравнивается с числом из сводного отчёта.

Запустить отчёт без браузера можно командой `npm run report` (или `npm run report -- 2026-12-06 2026-12-07` для периода).

## Что добавить в рабочей версии

- **`seller_accounts`** — кабинеты продавца на площадках (токены в хранилище секретов) и `account_id` в операциях, если кабинетов несколько.
- **`daily_facts`** — агрегаты товар × площадка × день (выручка, себестоимость, расходы по статьям), которые обновляются после пересчёта FIFO. Отчёт за любой период строится по ним без чтения сырых строк.
- **Секционирование** `sales`, `expenses`, `fifo_allocations` и `raw_records` по месяцам, когда объём станет большим.
- **Версионирование справочника цен закупки и корректировок поступлений** — для аудита: кто, когда и что поменял.
