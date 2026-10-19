-- Immutable shop logos are stored once, not copied into each new sale.
CREATE TABLE shop_logo_assets (
  id TEXT PRIMARY KEY,
  sha256 TEXT,
  data_url TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_shop_logo_assets_sha256 ON shop_logo_assets(sha256);

ALTER TABLE shops ADD COLUMN logo_asset_id TEXT REFERENCES shop_logo_assets(id);

-- SQLite/D1 has no WebCrypto hash function. Deduplicate historical bytes here;
-- sha256 remains NULL for migration assets (uploads also check identical bytes).
INSERT INTO shop_logo_assets (id, sha256, data_url, created_at)
SELECT lower(hex(randomblob(16))), NULL, logo_data_url, MIN(created_at)
FROM shops WHERE logo_data_url IS NOT NULL AND logo_data_url <> ''
GROUP BY logo_data_url;

UPDATE shops SET logo_asset_id = (
  SELECT id FROM shop_logo_assets WHERE data_url = shops.logo_data_url LIMIT 1
) WHERE logo_data_url IS NOT NULL AND logo_data_url <> '';
UPDATE shops SET logo_data_url = NULL;

CREATE TRIGGER shop_logo_assets_no_update BEFORE UPDATE ON shop_logo_assets
BEGIN SELECT RAISE(ABORT, 'SHOP_LOGO_ASSET_IMMUTABLE'); END;
CREATE TRIGGER shop_logo_assets_no_delete BEFORE DELETE ON shop_logo_assets
BEGIN SELECT RAISE(ABORT, 'SHOP_LOGO_ASSET_IMMUTABLE'); END;
