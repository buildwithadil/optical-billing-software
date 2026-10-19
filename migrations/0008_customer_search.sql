CREATE TABLE customer_search_tokens (
  token TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('name', 'phone', 'phone_last4')),
  PRIMARY KEY (token, customer_id)
);

CREATE INDEX idx_customer_search_tokens_customer ON customer_search_tokens(customer_id);

WITH RECURSIVE
name_chars(customer_id, source, position, token) AS (
  SELECT id, lower(name), 0, '' FROM customers
  UNION ALL
  SELECT customer_id, source, position + 1,
         CASE WHEN substr(source, position + 1, 1) GLOB '[A-Za-z0-9]'
              THEN token || substr(source, position + 1, 1) ELSE '' END
  FROM name_chars
  WHERE position < length(source)
),
name_candidates(token, customer_id, kind, priority) AS (
  SELECT token, customer_id, 'name', 2
  FROM name_chars
  WHERE token <> '' AND (position = length(source) OR substr(source, position + 1, 1) NOT GLOB '[A-Za-z0-9]')
),
phone_sources(customer_id, source_kind, source) AS (
  SELECT id, 'phone', phone FROM customers
  UNION ALL
  SELECT id, 'phone', alt_phone FROM customers WHERE alt_phone IS NOT NULL
),
phone_chars(customer_id, source_kind, source, position, digits) AS (
  SELECT customer_id, source_kind, source, 0, '' FROM phone_sources
  UNION ALL
  SELECT customer_id, source_kind, source, position + 1,
         CASE WHEN substr(source, position + 1, 1) GLOB '[0-9]'
              THEN digits || substr(source, position + 1, 1) ELSE digits END
  FROM phone_chars
  WHERE position < length(source)
),
phone_values(customer_id, digits) AS (
  SELECT customer_id, digits FROM phone_chars
  WHERE position = length(source) AND digits <> ''
),
phone_candidates(token, customer_id, kind, priority) AS (
  SELECT digits, customer_id, 'phone', 0 FROM phone_values
  UNION ALL
  SELECT substr(digits, -4), customer_id, 'phone_last4', 1 FROM phone_values WHERE length(digits) >= 4
),
candidates(token, customer_id, kind, priority) AS (
  SELECT token, customer_id, kind, priority FROM name_candidates
  UNION ALL
  SELECT token, customer_id, kind, priority FROM phone_candidates
),
ranked(token, customer_id, kind, priority, row_number) AS (
  SELECT token, customer_id, kind, priority,
         row_number() OVER (PARTITION BY token, customer_id ORDER BY priority)
  FROM candidates
)
INSERT INTO customer_search_tokens (token, customer_id, kind)
SELECT token, customer_id, kind FROM ranked WHERE row_number = 1;
