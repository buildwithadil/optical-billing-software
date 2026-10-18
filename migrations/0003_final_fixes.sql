-- Item 1: invoice paper format. Applied migrations are append-only.
ALTER TABLE shops ADD COLUMN paper_format TEXT NOT NULL DEFAULT '5X7'
  CHECK (paper_format IN ('5X7', 'A4', 'THERMAL80'));

-- Item 2: inline lens names and case-insensitive catalog names.
-- Keep historical duplicate categories and their IDs. New duplicates are blocked
-- by triggers; the API adds the optional unique index once no duplicates remain.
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
