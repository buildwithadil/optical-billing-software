-- Add an optional second shop contact phone. Applied migrations are append-only.

ALTER TABLE shops ADD COLUMN phone2 TEXT;
