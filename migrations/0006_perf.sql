-- Performance indexes for bounded sales and payment lookups.
-- This migration is intentionally the only schema migration in the perf pass;
-- the paid_paise cache and its partial dues index are added here in item 3.

CREATE INDEX idx_sales_shop_created_id
  ON sales(shop_id, created_at DESC, id DESC);

CREATE INDEX idx_sales_shop_seq
  ON sales(shop_id, seq);

CREATE INDEX idx_payments_sale_received
  ON payments(sale_id, received_at DESC, id DESC);

ALTER TABLE sales ADD COLUMN paid_paise INTEGER NOT NULL DEFAULT 0;

UPDATE sales
SET paid_paise = COALESCE((
  SELECT SUM(CASE WHEN kind = 'refund' THEN -amount_paise ELSE amount_paise END)
  FROM payments
  WHERE payments.sale_id = sales.id
), 0);

CREATE INDEX idx_sales_active_due
  ON sales(shop_id, created_at)
  WHERE status = 'active' AND paid_paise < total_paise;
