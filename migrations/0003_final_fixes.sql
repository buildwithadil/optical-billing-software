-- Item 1: invoice paper format. Applied migrations are append-only.
ALTER TABLE shops ADD COLUMN paper_format TEXT NOT NULL DEFAULT '5X7'
  CHECK (paper_format IN ('5X7', 'A4', 'THERMAL80'));
