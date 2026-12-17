-- Движение товара по себестоимости за период [:from; :to], по товарам:
--   остаток на начало + закуплено − списано в продажи (FIFO) = остаток на конец.
-- Сверка «остаток на конец» с отчётом об остатках — встроенная проверка расчёта.
WITH
receipts_x AS (
  SELECT product_id,
         SUM(CASE WHEN receipt_date <  :from THEN qty ELSE 0 END)              AS qty_before,
         SUM(CASE WHEN receipt_date <  :from THEN qty * unit_cost ELSE 0 END)  AS value_before,
         SUM(CASE WHEN receipt_date BETWEEN :from AND :to THEN qty ELSE 0 END)             AS qty_in,
         SUM(CASE WHEN receipt_date BETWEEN :from AND :to THEN qty * unit_cost ELSE 0 END) AS value_in
  FROM receipts
  GROUP BY product_id
),
consumed_x AS (
  SELECT s.product_id,
         SUM(CASE WHEN s.sale_date <  :from THEN a.qty ELSE 0 END)                AS qty_before,
         SUM(CASE WHEN s.sale_date <  :from THEN a.qty * a.unit_cost ELSE 0 END)  AS value_before,
         SUM(CASE WHEN s.sale_date BETWEEN :from AND :to THEN a.qty ELSE 0 END)               AS qty_out,
         SUM(CASE WHEN s.sale_date BETWEEN :from AND :to THEN a.qty * a.unit_cost ELSE 0 END) AS value_out
  FROM fifo_allocations a
  JOIN sales s ON s.id = a.sale_id
  GROUP BY s.product_id
)
SELECT p.id                                                         AS product_id,
       p.name                                                       AS product_name,
       COALESCE(r.qty_before, 0)   - COALESCE(c.qty_before, 0)      AS opening_qty,
       COALESCE(r.value_before, 0) - COALESCE(c.value_before, 0)    AS opening_value,
       COALESCE(r.qty_in, 0)                                        AS purchased_qty,
       COALESCE(r.value_in, 0)                                      AS purchased_value,
       COALESCE(c.qty_out, 0)                                       AS sold_qty,
       COALESCE(c.value_out, 0)                                     AS sold_cost,
       COALESCE(r.qty_before, 0) + COALESCE(r.qty_in, 0)
         - COALESCE(c.qty_before, 0) - COALESCE(c.qty_out, 0)       AS closing_qty,
       COALESCE(r.value_before, 0) + COALESCE(r.value_in, 0)
         - COALESCE(c.value_before, 0) - COALESCE(c.value_out, 0)   AS closing_value
FROM products p
LEFT JOIN receipts_x r ON r.product_id = p.id
LEFT JOIN consumed_x c ON c.product_id = p.id
ORDER BY p.name;
