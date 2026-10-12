-- Local development seed only. Do not run this against a remote database.

INSERT OR IGNORE INTO shops (
  id,
  name,
  address,
  city,
  state,
  state_code,
  phone,
  invoice_prefix,
  invoice_format,
  created_at,
  updated_at
) VALUES
  (
    '00000000-0000-4000-8000-000000000001',
    'Sample Optical - Main Street',
    '12 Main Street',
    'Pune',
    'Maharashtra',
    '27',
    '+91 90000 00001',
    'MAIN',
    '{PREFIX}/{FY}/{SEQ4}',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    'Sample Optical - Market Road',
    '48 Market Road',
    'Pune',
    'Maharashtra',
    '27',
    '+91 90000 00002',
    'MARKET',
    '{PREFIX}/{FY}/{SEQ4}',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  );

INSERT OR IGNORE INTO categories (
  id,
  name,
  kind,
  requires_rx,
  gst_rate_bp,
  sort_order,
  active
) VALUES
  ('00000000-0000-4000-8000-000000000101', 'Frame', 'frame', 0, 0, 10, 1),
  ('00000000-0000-4000-8000-000000000102', 'Lens', 'lens', 1, 0, 20, 1),
  ('00000000-0000-4000-8000-000000000103', 'Contact Lens', 'contact_lens', 1, 0, 30, 1),
  ('00000000-0000-4000-8000-000000000104', 'Sunglasses', 'sunglasses', 0, 0, 40, 1),
  ('00000000-0000-4000-8000-000000000105', 'Accessory', 'accessory', 0, 0, 50, 1);
