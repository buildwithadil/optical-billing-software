-- Local development seed only. Do not run this against a remote database.
-- Test shopkeeper credentials: shopkeeper / Shopkeeper123!

INSERT OR IGNORE INTO users (
  id,
  username,
  name,
  role,
  password_hash,
  active,
  created_at
) VALUES (
  '00000000-0000-4000-8000-000000000201',
  'shopkeeper',
  'Sample Shopkeeper',
  'shopkeeper',
  '100000:cThl4XgaYLlqNfM3l6X5ag:Lqsten-0YpvLOeE2HLdh3NjUqlEDGs2XzaQ-KDNrf5I',
  1,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);

INSERT OR IGNORE INTO user_shops (user_id, shop_id)
VALUES (
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000001'
);
