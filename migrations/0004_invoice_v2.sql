-- Invoice v2: delivery metadata and reusable brand logos. Applied migrations are append-only.

ALTER TABLE sales ADD COLUMN delivery_date TEXT;
ALTER TABLE sales ADD COLUMN logo_ids TEXT NOT NULL DEFAULT '[]';

-- Logo data is immutable after creation. Name, ordering, and active state may be
-- changed, but rows are never replaced or deleted.
CREATE TABLE brand_logos (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  data_url   TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_brand_logos_active_order ON brand_logos(active, sort_order, name COLLATE NOCASE, id);
