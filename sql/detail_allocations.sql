-- Детализация себестоимости: из каких партий списана каждая продажа периода.
SELECT a.sale_id,
       a.receipt_id,
       r.receipt_date,
       r.external_id   AS receipt_doc,
       a.qty,
       a.unit_cost,
       a.qty * a.unit_cost AS cost
FROM fifo_allocations a
JOIN receipts r ON r.id = a.receipt_id
JOIN sales s ON s.id = a.sale_id
WHERE s.sale_date BETWEEN :from AND :to
  AND (:product_id IS NULL OR s.product_id = :product_id)
  AND (:marketplace IS NULL OR s.marketplace = :marketplace)
ORDER BY a.sale_id, r.receipt_date, r.id;
