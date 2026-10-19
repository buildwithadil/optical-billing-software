-- SCHEMA.sql — Optical POS (Cloudflare D1 / SQLite)
-- Becomes migrations/0001_init.sql. After it is applied, never edit it; add 0002_*.sql etc.
-- Conventions: ids are UUID text; money is INTEGER paise; rates are INTEGER basis points (1200 = 12%);
-- timestamps are UTC ISO-8601 text.

PRAGMA foreign_keys = ON;

-- ───────── Immutable shop logo assets ─────────
CREATE TABLE shop_logo_assets (
  id TEXT PRIMARY KEY,
  sha256 TEXT,
  data_url TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_shop_logo_assets_sha256 ON shop_logo_assets(sha256);
CREATE TRIGGER shop_logo_assets_no_update BEFORE UPDATE ON shop_logo_assets
BEGIN SELECT RAISE(ABORT, 'SHOP_LOGO_ASSET_IMMUTABLE'); END;
CREATE TRIGGER shop_logo_assets_no_delete BEFORE DELETE ON shop_logo_assets
BEGIN SELECT RAISE(ABORT, 'SHOP_LOGO_ASSET_IMMUTABLE'); END;

-- ───────── Shops ─────────
CREATE TABLE shops (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,                 -- name printed on the bill
  legal_name       TEXT,
  address          TEXT,
  city             TEXT,
  state            TEXT,
  state_code       TEXT,                          -- GST state code, e.g. '27'
  pincode          TEXT,
  phone            TEXT,                            -- one or two normalized mobile/STD-coded landline numbers, comma-separated
  phone2           TEXT,                            -- optional second shop contact phone
  email            TEXT,
  gstin            TEXT,                          -- EMPTY/NULL = GST not applied, never shown on bill
  tax_inclusive    INTEGER NOT NULL DEFAULT 1,    -- 1 = prices include GST (only used when gstin is set)
  upi_vpa          TEXT,                          -- e.g. shopname@bank
  upi_payee_name   TEXT,
  invoice_prefix   TEXT NOT NULL,                 -- e.g. 'SHOP1'
  invoice_format   TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ4}',
  logo_data_url    TEXT,                          -- legacy column; cleared by 0007, uploads go to immutable assets
  logo_asset_id    TEXT REFERENCES shop_logo_assets(id),
  invoice_accent   TEXT,                          -- hex, per-shop invoice color
  invoice_header   TEXT,
  invoice_footer   TEXT,
  invoice_terms    TEXT,
  paper_size       TEXT NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4','THERMAL80')), -- legacy snapshot compatibility
  paper_format     TEXT NOT NULL DEFAULT '5X7' CHECK (paper_format IN ('5X7','A4','THERMAL80')),
  active           INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

-- ───────── Users & sessions ─────────
CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name           TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('admin','shopkeeper')),
  password_hash  TEXT NOT NULL,                   -- 'iterations:salt:hash' (PBKDF2-SHA256)
  active         INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL,
  last_login_at  TEXT
);

CREATE TABLE user_shops (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shop_id  TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, shop_id)
);

CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,                 -- SHA-256 of the cookie token
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  user_agent    TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE login_attempts (
  key           TEXT PRIMARY KEY,                 -- 'u:<username>' or 'ip:<addr>'
  fail_count    INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  updated_at    TEXT NOT NULL
);

-- ───────── Settings (theme and general; legacy catalog options are unused) ─────────
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,                   -- 'theme' | 'general' (legacy catalog_options rows are unused)
  value       TEXT NOT NULL,                      -- JSON
  updated_at  TEXT NOT NULL,
  updated_by  TEXT REFERENCES users(id)
);

-- Append-only reusable invoice brand logos. Data is immutable; admins may update
-- name, active state, and ordering, but never replace the image or delete a row.
CREATE TABLE brand_logos (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  data_url   TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_brand_logos_active_order ON brand_logos(active, sort_order, name COLLATE NOCASE, id);

-- ───────── Categories (names only; products table is retained but unused) ─────────
CREATE TABLE categories (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,                    -- Frame, Lens, Contact Lens, Sunglasses, Accessory...
  kind          TEXT NOT NULL DEFAULT 'other'
                CHECK (kind IN ('frame','lens','contact_lens','sunglasses','accessory','service','other')),
  requires_rx   INTEGER NOT NULL DEFAULT 0,
  hsn           TEXT,                             -- used only when GST applies
  gst_rate_bp   INTEGER NOT NULL DEFAULT 0,       -- configured by admin, never hard-coded
  sort_order    INTEGER NOT NULL DEFAULT 0,
  active        INTEGER NOT NULL DEFAULT 1
);
-- The API optionally adds a unique index once historical duplicates are gone.
CREATE INDEX idx_categories_name_lookup ON categories(name COLLATE NOCASE);
CREATE INDEX idx_categories_active_order ON categories(active, sort_order, name COLLATE NOCASE);
CREATE TRIGGER categories_name_insert_unique
BEFORE INSERT ON categories
WHEN EXISTS (SELECT 1 FROM categories WHERE name = NEW.name COLLATE NOCASE)
BEGIN
  SELECT RAISE(ABORT, 'CATEGORY_NAME_EXISTS');
END;
CREATE TRIGGER categories_name_update_unique
BEFORE UPDATE OF name ON categories
WHEN NEW.name <> OLD.name
  AND EXISTS (SELECT 1 FROM categories WHERE name = NEW.name COLLATE NOCASE AND id <> OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'CATEGORY_NAME_EXISTS');
END;

-- Inline lens names are shared by all shops and can be used in sale details.
CREATE TABLE lens_names (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_lens_names_name_nocase ON lens_names(name COLLATE NOCASE);
CREATE INDEX idx_lens_names_active_order ON lens_names(active, sort_order, name COLLATE NOCASE);

CREATE TABLE products (
  id                   TEXT PRIMARY KEY,
  category_id          TEXT NOT NULL REFERENCES categories(id),
  name                 TEXT NOT NULL,
  brand                TEXT,
  default_price_paise  INTEGER NOT NULL DEFAULT 0,
  hsn                  TEXT,                      -- overrides category
  gst_rate_bp          INTEGER,                   -- NULL = use category rate
  details_json         TEXT,                      -- optional defaults (lens type, index, coating...)
  active               INTEGER NOT NULL DEFAULT 1,
  created_at           TEXT NOT NULL
);
-- Products are retained for historical foreign keys only and are not used by the application.
CREATE INDEX idx_products_category ON products(category_id, active);

-- ───────── Customers & prescriptions ─────────
CREATE TABLE customers (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,                      -- searchable, NOT unique (families share numbers)
  alt_phone   TEXT,
  email       TEXT,
  address     TEXT,
  state_code  TEXT,                               -- optional, for IGST decision
  dob         TEXT,
  notes       TEXT,
  created_by  TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_customers_phone ON customers(phone);
CREATE INDEX idx_customers_name  ON customers(name COLLATE NOCASE);
CREATE INDEX idx_customers_created ON customers(created_at DESC, id DESC);

CREATE TABLE customer_search_tokens (
  token TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('name', 'phone', 'phone_last4')),
  PRIMARY KEY (token, customer_id)
);
CREATE INDEX idx_customer_search_tokens_customer ON customer_search_tokens(customer_id);

-- Immutable: to change a prescription, insert a new row.
CREATE TABLE prescriptions (
  id           TEXT PRIMARY KEY,
  customer_id  TEXT NOT NULL REFERENCES customers(id),
  rx_date      TEXT NOT NULL,                     -- date of the test, YYYY-MM-DD
  -- Core (required group): right eye
  r_sph REAL, r_cyl REAL, r_axis INTEGER, r_add REAL,
  -- Core (required group): left eye
  l_sph REAL, l_cyl REAL, l_axis INTEGER, l_add REAL,
  -- Optional but present
  pd_total REAL, r_pd REAL, l_pd REAL,
  r_prism TEXT, r_base TEXT, l_prism TEXT, l_base TEXT,
  r_va TEXT, l_va TEXT,                           -- vision / visual acuity
  purpose      TEXT,                              -- distance / near / reading / progressive...
  doctor_name  TEXT,
  notes        TEXT,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_rx_customer ON prescriptions(customer_id, rx_date DESC);

-- ───────── Sales ─────────
CREATE TABLE invoice_counters (
  shop_id   TEXT NOT NULL REFERENCES shops(id),
  fy        TEXT NOT NULL,                        -- '26-27'
  last_seq  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (shop_id, fy)
);

CREATE TABLE sales (
  id                 TEXT PRIMARY KEY,            -- client-generated UUID (idempotency key)
  shop_id            TEXT NOT NULL REFERENCES shops(id),
  customer_id        TEXT NOT NULL REFERENCES customers(id),
  prescription_id    TEXT REFERENCES prescriptions(id),
  delivery_date      TEXT,                          -- optional YYYY-MM-DD promised/collection date
  logo_ids           TEXT NOT NULL DEFAULT '[]',    -- JSON array snapshot of selected brand logo IDs
  fy                 TEXT NOT NULL,
  seq                INTEGER NOT NULL,
  invoice_no         TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  -- totals (all server-computed)
  subtotal_paise     INTEGER NOT NULL,            -- sum of line gross before discount
  discount_paise     INTEGER NOT NULL DEFAULT 0,
  taxable_paise      INTEGER NOT NULL,
  cgst_paise         INTEGER NOT NULL DEFAULT 0,
  sgst_paise         INTEGER NOT NULL DEFAULT 0,
  igst_paise         INTEGER NOT NULL DEFAULT 0,
  round_off_paise    INTEGER NOT NULL DEFAULT 0,
  total_paise        INTEGER NOT NULL,
  -- tax snapshot
  gst_applied        INTEGER NOT NULL DEFAULT 0,
  tax_inclusive      INTEGER NOT NULL DEFAULT 1,
  paid_paise         INTEGER NOT NULL DEFAULT 0,    -- cached ledger total; payments remain the source of truth
  -- snapshots so old bills never change
  shop_snapshot      TEXT NOT NULL,               -- JSON; new sales store logo_asset_id only, never image bytes
  customer_snapshot  TEXT NOT NULL,               -- JSON
  notes              TEXT,
  created_by         TEXT NOT NULL REFERENCES users(id),
  created_at         TEXT NOT NULL,
  cancelled_by       TEXT REFERENCES users(id),
  cancelled_at       TEXT,
  cancel_reason      TEXT,
  UNIQUE (shop_id, fy, seq)
);
CREATE INDEX idx_sales_shop_date ON sales(shop_id, created_at DESC);
CREATE INDEX idx_sales_shop_created_id ON sales(shop_id, created_at DESC, id DESC);
CREATE INDEX idx_sales_shop_seq ON sales(shop_id, seq);
CREATE INDEX idx_sales_created ON sales(created_at DESC, id DESC);
CREATE INDEX idx_sales_customer  ON sales(customer_id, created_at DESC);
CREATE INDEX idx_sales_invoice   ON sales(invoice_no);
CREATE INDEX idx_sales_active_due ON sales(shop_id, created_at)
  WHERE status = 'active' AND paid_paise < total_paise;

CREATE TABLE sale_items (
  id               TEXT PRIMARY KEY,
  sale_id          TEXT NOT NULL REFERENCES sales(id),
  sort_order       INTEGER NOT NULL DEFAULT 0,
  category_id      TEXT REFERENCES categories(id),
  product_id       TEXT REFERENCES products(id),
  category_name    TEXT NOT NULL,                 -- snapshot
  name             TEXT NOT NULL,                 -- snapshot
  details_json     TEXT,                          -- lens type/index/coating, frame model/color/size...
  qty              INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gross_paise      INTEGER NOT NULL,              -- qty * unit price
  discount_paise   INTEGER NOT NULL DEFAULT 0,    -- allocated share of sale discount
  hsn              TEXT,                          -- snapshot (only meaningful if gst_applied)
  gst_rate_bp      INTEGER NOT NULL DEFAULT 0,    -- snapshot
  taxable_paise    INTEGER NOT NULL,
  tax_paise        INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL
);
CREATE INDEX idx_items_sale ON sale_items(sale_id);

-- Append-only. paid = SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END); balance = total - paid.
CREATE TABLE payments (
  id            TEXT PRIMARY KEY,                 -- client-generated UUID (idempotent)
  sale_id       TEXT NOT NULL REFERENCES sales(id),
  kind          TEXT NOT NULL CHECK (kind IN ('full','advance','balance','refund')),
  method        TEXT NOT NULL CHECK (method IN ('cash','upi')),
  amount_paise  INTEGER NOT NULL CHECK (amount_paise > 0),
  upi_ref       TEXT,                             -- optional last digits of UTR
  note          TEXT,
  received_by   TEXT NOT NULL REFERENCES users(id),
  received_at   TEXT NOT NULL
);
CREATE INDEX idx_payments_sale ON payments(sale_id);
CREATE INDEX idx_payments_sale_received ON payments(sale_id, received_at DESC, id DESC);
CREATE INDEX idx_payments_date ON payments(received_at);
CREATE INDEX idx_payments_received ON payments(received_at DESC, id DESC);

-- ───────── Audit ─────────
CREATE TABLE audit_log (
  id         TEXT PRIMARY KEY,
  user_id    TEXT REFERENCES users(id),
  shop_id    TEXT REFERENCES shops(id),
  action     TEXT NOT NULL,                       -- 'login','login_failed','sale.create','sale.cancel','payment.add',...
  entity     TEXT,
  entity_id  TEXT,
  meta_json  TEXT,                                -- never passwords/PINs
  at         TEXT NOT NULL
);
CREATE INDEX idx_audit_at ON audit_log(at DESC);

-- ───────── Atomic invoice number + sale insert (reference pattern for DB.batch) ─────────
-- 1) INSERT INTO invoice_counters(shop_id, fy, last_seq) VALUES (?, ?, 0) ON CONFLICT DO NOTHING;
-- 2) UPDATE invoice_counters SET last_seq = last_seq + 1 WHERE shop_id = ? AND fy = ?;
-- 3) INSERT INTO sales (id, shop_id, fy, seq, invoice_no, ...)
--      VALUES (?, ?, ?, (SELECT last_seq FROM invoice_counters WHERE shop_id = ? AND fy = ?), ?, ...);
--    (invoice_no text is built in code from the format + the seq read inside the same batch,
--     or built in SQL; choose one approach and keep it covered by a test.)
-- 4) INSERT INTO sale_items ...; 5) INSERT INTO payments ...; 6) INSERT INTO audit_log ...
-- All inside one DB.batch([...]) so a failure (including a duplicate sale id on retry) rolls back the counter bump.
