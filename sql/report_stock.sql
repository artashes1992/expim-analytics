-- Остатки на конец дня :as_of по партиям (слоям FIFO) и их стоимость по цене закупки.
-- qty_left = поступило в партии − списано из неё продажами с датой не позже :as_of.
WITH consumed AS (
  SELECT a.receipt_id, SUM(a.qty) AS qty
  FROM fifo_allocations a
  JOIN sales s ON s.id = a.sale_id
  WHERE s.sale_date <= :as_of
  GROUP BY a.receipt_id
)
SELECT r.id                                   AS receipt_id,
       r.receipt_date,
       r.external_id                          AS doc,
       r.product_id,
       p.name                                 AS product_name,
       r.qty                                  AS qty_received,
       r.unit_cost,
       r.qty - COALESCE(c.qty, 0)             AS qty_left,
       (r.qty - COALESCE(c.qty, 0)) * r.unit_cost AS value_left
FROM receipts r
JOIN products p ON p.id = r.product_id
LEFT JOIN consumed c ON c.receipt_id = r.id
WHERE r.receipt_date <= :as_of
ORDER BY p.name, r.receipt_date, r.id;
