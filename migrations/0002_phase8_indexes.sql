-- Phase 8 list/report indexes. Applied migrations are append-only.
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_customers_created ON customers(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_payments_received ON payments(received_at DESC, id DESC);
