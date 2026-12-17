-- Детализация расходов периода (по тем же правилам отнесения на период, что и в report_pnl.sql).
SELECT e.id,
       COALESCE(s.sale_date, e.expense_date)   AS period_date,
       e.expense_date,
       COALESCE(e.marketplace, s.marketplace)  AS marketplace,
       COALESCE(e.product_id, s.product_id)    AS product_id,
       p.name                                  AS product_name,
       e.category,
       c.name                                  AS category_name,
       e.amount,
       e.sale_id,
       e.external_id,
       e.source
FROM expenses e
LEFT JOIN sales s ON s.id = e.sale_id
LEFT JOIN products p ON p.id = COALESCE(e.product_id, s.product_id)
JOIN expense_categories c ON c.code = e.category
WHERE COALESCE(s.sale_date, e.expense_date) BETWEEN :from AND :to
  AND (:product_id IS NULL OR COALESCE(e.product_id, s.product_id) = :product_id)
  AND (:marketplace IS NULL OR COALESCE(e.marketplace, s.marketplace) = :marketplace)
  AND (:category IS NULL OR e.category = :category)
ORDER BY period_date, e.sale_id, e.id;
