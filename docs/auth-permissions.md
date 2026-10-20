# Authentication and permissions

This is the current local/deployed verification checklist. Use disposable local
data for the examples. Never commit passwords, setup tokens, cookies, database
files, or real customer data.

## Local preparation

```sh
cp .dev.vars.example .dev.vars
# Set a private local SETUP_TOKEN in .dev.vars.
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

The first-user setup endpoint is open only while `users` is empty and a setup
token is configured. Use private values in the commands below:

```sh
curl http://127.0.0.1:8787/api/auth/setup
curl -i -X POST http://127.0.0.1:8787/api/auth/setup \
  -H 'Content-Type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  --data '{"username":"<local-admin>","name":"<local-name>","password":"<private-password>","setup_token":"<private-token>"}'
curl -i -c "$RUN/admin.cookies" -X POST http://127.0.0.1:8787/api/auth/login \
  -H 'Content-Type: application/json' -H 'X-Requested-With: XMLHttpRequest' \
  --data '{"username":"<local-admin>","password":"<private-password>"}'
curl -b "$RUN/admin.cookies" http://127.0.0.1:8787/api/auth/me
```

The first GET returns `{ "open": true }`; a second setup attempt returns
`404 SETUP_CLOSED`. HTTPS or a deployed Worker is required when checking secure
cookie behavior.

## Required auth checks

- No cookie on `GET /api/auth/me` returns `401 UNAUTHORIZED`.
- Mutating requests without JSON content type and `X-Requested-With` return
  `403 CSRF_CHECK_FAILED`.
- Five failed logins for the same username/IP trigger the documented lockout;
  the next attempt returns `429 LOGIN_LOCKED` without revealing account state.
- `POST /api/auth/logout` is idempotent and the old cookie then receives 401.
- `POST /api/auth/change-password` and admin resets require matching confirmation
  fields and revoke the affected sessions. PBKDF2 remains at 100,000 iterations.

Create a disposable shopkeeper with `npm run db:seed:auth:local` or through the
admin UI, then verify that the keeper can access assigned shops only. Admin
probes return `{ "ok": true, "role": "admin" }`; shopkeepers receive
`403 INSUFFICIENT_PERMISSIONS` for admin-only routes.

## Current route matrix

All authenticated mutating routes also pass the global JSON + CSRF guard. Admin
means an authenticated user with role `admin`; assigned-shop means a shopkeeper
may use only a shop assigned through `user_shops`.

| Route | Guard | Notes |
|---|---|---|
| `GET /api/health` | Public | Health probe only |
| `GET /api/auth/setup` | Public | Reports setup state |
| `POST /api/auth/setup`, `/login` | Public | Setup token or login throttling |
| `POST /api/auth/logout` | Public/idempotent | Deletes only presented session |
| `GET /api/auth/me` | Authenticated | Returns assigned shops |
| `GET /api/settings/theme` | Public | Validated login branding |
| `PUT /api/settings/theme` | Admin | Theme and contrast settings |
| `GET /api/shops` | Authenticated | Admin gets full data; keeper gets assigned public data |
| `POST/PATCH /api/shops` | Admin | Shop settings and branding |
| `GET/POST/PATCH /api/users` | Admin | User lifecycle and assignments |
| `GET /api/users/billers?shop_id=` | Authenticated + shop access | Active, shop-eligible `{id,name,role}` only; not user administration |
| `GET /api/audit`, `/api/export/*` | Admin | Audit and allowlisted exports |
| `GET /api/categories`, `/api/lens-names` | Authenticated | Active rows; admin may include inactive rows |
| `POST/PATCH /api/categories`, `/api/lens-names` | Authenticated | Keeper may create/rename; admin controls lifecycle fields |
| `DELETE /api/categories/:id`, `/api/lens-names/:id` | Admin | Delete unused rows; hide bill-referenced rows |
| `GET/POST/PATCH /api/brand-logos` | Authenticated/admin writes | Inactive rows are returned for admin settings |
| `DELETE /api/brand-logos/:id` | Admin | Delete unused logo; hide snapshot-referenced logo |
| `GET/POST /api/customers`, customer detail/prescriptions | Authenticated | History is shop-filtered for keepers |
| `POST /api/sales` | Authenticated + assigned shop | Server recomputes totals and snapshots |
| `GET /api/sales`, `/api/sales/:id` | Authenticated + assigned shop | IDOR and shop scope enforced |
| Sale payments | Authenticated + sale shop | Idempotent append-only ledger |
| Cancel/refund | Admin + sale shop | Required reason / paid-amount cap |
| Reports | Authenticated + assigned shop | Keeper filters are constrained |

## Billed-by attribution

The sale wizard loads the active identities eligible for the selected shop from
`GET /api/users/billers?shop_id=<uuid>`. Administrators can bill for any active
administrator or active shopkeeper assigned to that shop. Shopkeepers can only use
the same shop-scoped list; the endpoint does not expose password hashes, tokens,
usernames, or administration fields. Inactive users and users assigned only to
another shop are excluded.

The selected ID is validated again on `POST /api/sales`. The authenticated session
remains the authorization and audit actor (`created_by`, `received_by`, and audit
`user_id`). The server snapshots the selected display name in `shop_snapshot.billed_by`
and records the selected ID/name only as non-secret sale audit metadata. Renaming or
deactivating that user later does not rewrite an invoice. A legacy invoice with no
saved value renders a neutral `Unknown` label; it is never filled from a live user
name.

The browser caches the eligible identity list for the selected user/shop so an
offline draft does not need a lookup on every retry. A new offline sale still must
be server-validated before it receives an invoice number. A retry using the same
sale UUID returns the existing snapshot even if the selected user was subsequently
deactivated; a new sale with that ID is rejected until another active identity is
selected.

## Removal and invoice-preservation checks

As an admin, create one unused category, one bill-referenced category, one
unused lens name, one bill-referenced lens name, one unused brand logo, and one
logo included in a completed sale snapshot. Verify:

1. Unused rows return `outcome: "deleted"` and disappear from the active list.
2. Referenced rows return `outcome: "hidden"`, remain in the admin inactive list,
   and the response explains that existing bills keep their name/logo.
3. Keeper DELETE requests return `403 INSUFFICIENT_PERMISSIONS`.
4. The old invoice and cached/offline invoice still render the original
   category/lens/logo snapshot after the admin action.
5. Every successful removal/hide creates an audit entry with the outcome and
   reference count. No `0009` migration is required: the real category FKs are
   `products.category_id` and `sale_items.category_id`, lens references are
   JSON bill snapshots, brand references are `sales.logo_ids` JSON, and no
   category/lens/brand delete trigger blocks the guarded server operation.

Run the automated permission and removal coverage from a fresh disposable
database with `node scripts/readiness-api.mjs` and
`node scripts/readiness-matrix.mjs`. A local pass is not production approval;
the owner must separately verify Cloudflare plan/CPU, backup restore, UPI
settlement, physical printing, and device behavior.
