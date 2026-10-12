# Authentication and permission checklist

This checklist is for local or deployed manual verification. It uses the documented
JSON API and does not put passwords or setup tokens in audit metadata.

## Local preparation

```bash
cp .dev.vars.example .dev.vars
# Edit .dev.vars and choose a local SETUP_TOKEN.
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

The setup endpoint is available only while `users` is empty and `SETUP_TOKEN` is configured.

## Setup and login

```bash
curl http://127.0.0.1:8787/api/auth/setup
```

Expected before setup:

```json
{"open":true}
```

Create the first admin. Replace the token with the value in `.dev.vars`.

```bash
curl -i -X POST http://127.0.0.1:8787/api/auth/setup \
  -H 'Content-Type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  --data '{"username":"admin","name":"Admin User","password":"AdminPassword123","setup_token":"replace-with-a-long-local-only-token"}'
```

The second setup attempt must return `404` with code `SETUP_CLOSED`.

Login with a cookie jar on HTTPS or a deployed Worker:

```bash
curl -i -c cookies.txt -X POST https://<worker>.workers.dev/api/auth/login \
  -H 'Content-Type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  --data '{"username":"admin","password":"AdminPassword123"}'
curl -b cookies.txt https://<worker>.workers.dev/api/auth/me
```

## Required authorization checks

1. No cookie to `GET /api/auth/me` returns `401` with code `UNAUTHORIZED`.
2. Missing `Content-Type: application/json` or `X-Requested-With` on any mutating endpoint returns `403` with code `CSRF_CHECK_FAILED`.
3. Seed a local shopkeeper with `npm run db:seed:auth:local`.
4. Login as `shopkeeper` with password `Shopkeeper123!`.
5. `GET /api/auth/admin-check` with the shopkeeper cookie returns `403` with code `INSUFFICIENT_PERMISSIONS`.
6. An admin cookie can call `GET /api/auth/admin-check` and receives `{ "ok": true, "role": "admin" }`.
7. `POST /api/auth/logout` returns `{ "ok": true }`; the same cookie must then receive `401` from `GET /api/auth/me`.

## Phase 3 admin settings checks

With the shopkeeper cookie:

1. `GET /api/shops` returns only assigned shops and public fields; it does not return GSTIN or invoice settings. The configured UPI ID/payee name are returned so the shopkeeper can display a payment QR.
2. `GET /api/catalog` succeeds and returns active catalog data.
3. `GET /api/users`, `GET /api/audit`, `GET /api/settings/general`, and `GET /api/settings/catalog_options` return `403`.
4. `POST /api/shops`, `POST /api/users`, `POST /api/catalog/categories`, and `PUT /api/settings/theme` return `403`.

With the admin cookie:

1. Admin can create two shops with different prefixes, UPI IDs, and GST settings.
2. Admin can create a shopkeeper, assign shops, reset its password, deactivate it, and revoke its sessions.
3. Admin can create/edit/deactivate categories and products.
4. `GET /api/audit` includes an entry for each successful Phase 3 change.

## Login throttling

Send five failed login requests using the same username and IP. The fifth failure
records the 15-minute lock. The next request returns `429` with code `LOGIN_LOCKED`.
The response remains generic and never says whether the username exists.

## Phase 5 sales checks

With an authenticated admin or an assigned shopkeeper cookie:

1. `POST /api/sales` with a new UUID creates one unpaid sale and returns a server invoice number.
2. Repeat the exact request with the same UUID. It returns the existing sale and does not create a second invoice.
3. Use a shopkeeper cookie with an unassigned `shop_id`; the response must be `403 SHOP_ACCESS_DENIED`.
4. Use a shop without GSTIN. The response must have `gst_applied: false` and zero CGST, SGST, and IGST.
5. Use a shop with GSTIN and a configured non-zero catalog rate. The response must include the server-computed tax breakup.
6. `GET /api/sales` supports shop, status, text search, date, and cursor filters.
7. `GET /api/sales/:id` returns item snapshots, shop/customer snapshots, and derived paid/balance values.

## Phase 6 payment checks

With an authenticated admin or an assigned shopkeeper cookie:

1. Create a sale with a first cash payment smaller than the total. The response contains an `advance`, a positive balance, and `payment_status: "Due"`.
2. Create a sale with no first payment, then post a balance payment. The response becomes `payment_status: "Paid"` when the balance reaches zero.
3. Retry the balance request with the same payment UUID. It returns the sale without adding a second payment or audit event.
4. Attempt an amount above the current balance. It returns `422 OVERPAYMENT` and creates no payment row.
5. On a shop with no UPI VPA, a UPI first or balance payment returns `422 UPI_NOT_CONFIGURED`.
6. A shopkeeper calling cancel or refund receives `403 INSUFFICIENT_PERMISSIONS`; an admin can cancel with a required reason and refund no more than the paid amount.
7. `GET /api/reports/dues?shop=` groups active sales with positive balances by customer and enforces shopkeeper assignments.

## Phase 9 route guard matrix

All `POST`, `PUT`, `PATCH`, and `DELETE` routes below also pass the global JSON +
`X-Requested-With` CSRF guard mounted at `/api`. Shopkeepers may access only the
assigned shops in routes marked **assigned shops**; admins bypass shop assignment
checks where the route is otherwise authenticated.

| Route | Guard | Scope / notes |
|---|---|---|
| `GET /api/health` | Public | Health probe only |
| `GET /api/auth/setup` | Public | Reports whether first-user setup is open |
| `POST /api/auth/setup` | Public + setup token | Only while `users` is empty; Zod body validation |
| `POST /api/auth/login` | Public | D1 username/IP throttling; Zod body validation |
| `POST /api/auth/logout` | Public, idempotent | Deletes only the presented session token and clears the cookie |
| `GET /api/auth/me` | Authenticated | Returns assigned shops for shopkeepers |
| `POST /api/auth/change-password` | Authenticated | Revokes all sessions after success |
| `GET /api/auth/admin-check` | Authenticated + admin | Admin probe |
| `GET /api/settings/theme` | Public | Login branding only; validated fallback |
| `PUT /api/settings/theme` | Authenticated + admin | Theme contrast enforced |
| `GET/PUT /api/settings/general` | Authenticated + admin | General settings |
| `GET/PUT /api/settings/catalog_options` | Authenticated + admin | Catalog option settings |
| `GET /api/shops` | Authenticated | Admin receives full shop data; shopkeeper receives assigned public fields |
| `POST/PATCH /api/shops` | Authenticated + admin | Shop branding/settings writes |
| `GET/POST/PATCH /api/users` | Authenticated + admin | User administration; deactivation revokes sessions |
| `POST /api/users/:id/reset-password` | Authenticated + admin | Password reset revokes all target sessions |
| `PUT /api/users/:id/shops` | Authenticated + admin | Shop assignments |
| `POST /api/users/:id/revoke-sessions` | Authenticated + admin | Deletes all target sessions |
| `GET /api/catalog` | Authenticated | Active catalog for all roles; inactive rows only for admins |
| `POST/PATCH /api/catalog/categories` | Authenticated + admin | Catalog writes |
| `POST/PATCH /api/catalog/products` | Authenticated + admin | Catalog writes |
| `GET/POST /api/customers` | Authenticated | Customers are shared across shops |
| `GET/PATCH /api/customers/:id` | Authenticated | Shared customer record; history is shop-filtered for shopkeepers |
| `GET/POST /api/customers/:id/prescriptions` | Authenticated | Shared customer prescriptions |
| `POST /api/sales` | Authenticated + assigned shop | Shop is active and assignment is checked before recomputation/write |
| `GET /api/sales` | Authenticated + assigned shop filter | Every returned sale is restricted to assigned shops for shopkeepers |
| `GET /api/sales/:id` | Authenticated + sale shop | By-ID shop access check prevents IDOR |
| `POST /api/sales/:id/payments` | Authenticated + sale shop | By-ID shop access check and append-only/idempotent payment ledger |
| `POST /api/sales/:id/cancel` | Authenticated + admin | Invoice number remains reserved |
| `POST /api/sales/:id/refund` | Authenticated + admin | Append-only refund; amount capped by paid ledger |
| `GET /api/reports/day` | Authenticated + assigned shop filters | Shopkeepers are limited to one day and assigned shops |
| `GET /api/reports/dues` | Authenticated + assigned shop filters | Shopkeepers are limited to assigned shops |
| `GET /api/export/:entity.csv` | Authenticated + admin | Allowlisted entities only; paged streaming export |
| `GET /api/audit` | Authenticated + admin | Administrative audit log |

The request parser caps JSON bodies at 512 KiB and all list/filter query strings
are parsed through Zod schemas with bounded pagination/search values. SQL values
are bound parameters; SQL statement variants use fixed source-defined queries and
allowlisted route definitions.
