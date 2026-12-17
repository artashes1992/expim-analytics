-- Отчёт о прибыли по товарам и маркетплейсам за период [:from; :to].
-- Этот запрос строит главные показатели прототипа: карточки сводки, таблицы «Товары» и «Маркетплейсы».
--
-- Правила:
--   * выручка = количество × цена продажи, по дате продажи;
--   * себестоимость = сумма списаний FIFO по продажам периода (fifo_allocations);
--   * расход, привязанный к продаже, относится на дату продажи (как в тестовых данных),
--     расход без продажи — на свою дату;
--   * прибыль = выручка − себестоимость − расходы; маржинальность = прибыль / выручка.
-- Суммы в копейках.
WITH
period_sales AS (
  SELECT s.id, s.product_id, s.marketplace, s.qty, s.qty * s.unit_price AS revenue
  FROM sales s
  WHERE s.sale_date BETWEEN :from AND :to
),
sale_cogs AS (
  SELECT a.sale_id, SUM(a.qty * a.unit_cost) AS cogs
  FROM fifo_allocations a
  GROUP BY a.sale_id
),
sales_agg AS (
  SELECT ps.product_id,
         ps.marketplace,
         COUNT(*)                   AS orders,
         SUM(ps.qty)                AS qty_sold,
         SUM(ps.revenue)            AS revenue,
         SUM(COALESCE(sc.cogs, 0))  AS cogs
  FROM period_sales ps
  LEFT JOIN sale_cogs sc ON sc.sale_id = ps.id
  GROUP BY ps.product_id, ps.marketplace
),
expenses_agg AS (
  SELECT COALESCE(e.product_id, s.product_id)   AS product_id,
         COALESCE(e.marketplace, s.marketplace) AS marketplace,
         SUM(CASE WHEN e.category = 'commission' THEN e.amount ELSE 0 END) AS commission,
         SUM(CASE WHEN e.category = 'logistics'  THEN e.amount ELSE 0 END) AS logistics,
         SUM(CASE WHEN e.category = 'ads'        THEN e.amount ELSE 0 END) AS ads,
         SUM(CASE WHEN e.category NOT IN ('commission', 'logistics', 'ads')
                  THEN e.amount ELSE 0 END)                                 AS other,
         SUM(e.amount)                                                      AS expenses
  FROM expenses e
  LEFT JOIN sales s ON s.id = e.sale_id
  WHERE COALESCE(s.sale_date, e.expense_date) BETWEEN :from AND :to
  GROUP BY 1, 2
),
keys AS (
  SELECT product_id, marketplace FROM sales_agg
  UNION
  SELECT product_id, marketplace FROM expenses_agg
)
SELECT k.product_id,
       COALESCE(p.name, 'Без товара')            AS product_name,
       k.marketplace,
       COALESCE(m.name, 'Без площадки')           AS marketplace_name,
       COALESCE(sa.orders, 0)                     AS orders,
       COALESCE(sa.qty_sold, 0)                   AS qty_sold,
       COALESCE(sa.revenue, 0)                    AS revenue,
       COALESCE(sa.cogs, 0)                       AS cogs,
       COALESCE(ea.commission, 0)                 AS commission,
       COALESCE(ea.logistics, 0)                  AS logistics,
       COALESCE(ea.ads, 0)                        AS ads,
       COALESCE(ea.other, 0)                      AS other,
       COALESCE(ea.expenses, 0)                   AS expenses,
       COALESCE(sa.revenue, 0) - COALESCE(sa.cogs, 0) - COALESCE(ea.expenses, 0) AS profit,
       ROUND(100.0 * (COALESCE(sa.revenue, 0) - COALESCE(sa.cogs, 0) - COALESCE(ea.expenses, 0))
             / NULLIF(sa.revenue, 0), 2)          AS margin_pct
FROM keys k
LEFT JOIN products     p  ON p.id = k.product_id
LEFT JOIN marketplaces m  ON m.code = k.marketplace
LEFT JOIN sales_agg    sa ON sa.product_id IS k.product_id AND sa.marketplace IS k.marketplace
LEFT JOIN expenses_agg ea ON ea.product_id IS k.product_id AND ea.marketplace IS k.marketplace
ORDER BY profit DESC, product_name, k.marketplace;
