-- Детализация: продажи периода с себестоимостью FIFO и расходами по каждой продаже.
-- :product_id и :marketplace — необязательные фильтры (NULL = все).
SELECT s.id,
       s.sale_date,
       s.marketplace,
       m.name                                   AS marketplace_name,
       s.product_id,
       p.name                                   AS product_name,
       s.qty,
       s.unit_price,
       s.qty * s.unit_price                     AS revenue,
       COALESCE((SELECT SUM(a.qty * a.unit_cost) FROM fifo_allocations a WHERE a.sale_id = s.id), 0) AS cogs,
       COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.sale_id = s.id), 0)                     AS expenses,
       COALESCE((SELECT f.qty FROM fifo_shortages f WHERE f.sale_id = s.id), 0)                       AS shortage_qty,
       s.external_id,
       s.source
FROM sales s
JOIN products p ON p.id = s.product_id
JOIN marketplaces m ON m.code = s.marketplace
WHERE s.sale_date BETWEEN :from AND :to
  AND (:product_id IS NULL OR s.product_id = :product_id)
  AND (:marketplace IS NULL OR s.marketplace = :marketplace)
ORDER BY s.sale_date, s.id;
