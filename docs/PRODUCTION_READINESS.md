# Production readiness — current handover (20 October 2026)

## Latest verdict: LOCAL HANDOVER READINESS PASS — OWNER CHECKS OPEN

The final handover changes pass the fresh and upgraded disposable-local runs.
This is not a production approval. The owner still needs Cloudflare plan/CPU,
quota, recovery, settlement, physical printing, device, and accounting sign-off.

## Current evidence

| Area | Latest actual evidence | Status |
|---|---|---|
| Customer search/logo/billed-by baseline | Fresh and upgraded disposable DB runs; 26/26 API groups, 189/189 matrix checks, 54/54 browser groups per DB, 94/94 polish assertions per DB, offline/PDF/security checks | PASS locally |
| TypeScript | `npm run typecheck` after catalog/logo/billed-by changes | PASS |
| Focused catalog removal | 35 route/catalog tests; unused rows delete, referenced rows hide, keeper DELETE is 403 | PASS |
| Focused brand removal | Brand-logo route tests cover delete, hide, audit path, and keeper 403 | PASS |
| Full unit suite | `npm test`: 41 files / 328 tests | PASS |
| Production build/dry run | `npm run build`: Vite assets and Wrangler dry-run | PASS |
| Fresh database | Migrations 0001–0008, setup, API/matrix/browser/offline/security/catalog/logo/billed-by flow; read-only inventory | PASS locally |
| Upgraded database | Existing admin/data on 0001–0007, apply 0008, retain closed setup, rerun full flow and inventory | PASS locally |
| Billed-by selection | Authenticated shop-scoped active-user endpoint, server validation, actor/snapshot separation, online/offline draft and retry checks | PASS locally |
| Cloudflare plan/CPU/D1 metadata | Local emulator does not prove these values | OWNER OPEN |
| Recovery, UPI, physical print, devices, accounting | Requires owner environment/sign-off | NOT TESTED |

The removal and billed-by implementation does not add `0009_remove.sql`. Existing real FKs are
`products.category_id` and `sale_items.category_id`, with `NO ACTION` delete
behavior. Lens names are retained as text in bill details and brand references
are JSON `sales.logo_ids`; no category/lens/brand delete trigger requires a
schema change. The server checks references first, hides used rows, permanently
deletes unused rows, and audits the outcome. Old invoice snapshots remain the
source of truth.

## Recorded final local gates

The fresh and upgraded runs used disposable local D1 state outside the checkout.
Both retained the upgraded administrator/data path, verified unused catalog/logo
deletion, referenced-row hiding, audit outcomes, sale snapshots, logo-slot
behavior, billed-by actor separation, and the route matrix. Browser assertions
passed 54/54 at 360, 768, and 1280 pixels on each database. The dedicated polish
flow passed 94/94 assertions per database, including removal failures, hidden-row
management, compact add forms, invoice cache preservation, and billed-by draft
selection. Offline unpaid and paid retries, validation, search scopes, security
(8/8), boundaries, concurrency, money, and PDF/logo assertions passed on both
runs. Generated fixtures, credentials, databases, and logs stayed outside the
repository.

## Required production gates

Run these on a new private local persistence directory and keep all credentials,
fixtures, logs, PDF tooling, and databases outside git:

```sh
npm run typecheck
npm test
npm run build
npx --no-install wrangler deploy --dry-run

READINESS_OUTPUT="$RUN/api.json" node scripts/readiness-api.mjs
node scripts/readiness-matrix.mjs
node scripts/readiness-browser.mjs
node scripts/readiness-offline.mjs
READINESS_PAID_RETRY=1 node scripts/readiness-offline.mjs
node scripts/readiness-security.mjs
node scripts/readiness-boundaries.mjs
node scripts/readiness-concurrency.mjs
node scripts/readiness-validation.mjs
node scripts/readiness-search-scopes.mjs
node scripts/readiness-polish.mjs
```

The API flow must cover fresh setup and upgraded closed setup, category/lens
delete-or-hide, brand-logo delete-or-hide, audit entries, permissions, old
invoice rendering, cached/offline rendering, logo-slot reuse, idempotency,
payment/cancel/refund, search, and security. The browser run is assertion-only:
no screenshots, recordings, traces, saved PDFs, or private fixtures are release
artifacts.

The reproducible combined fresh/upgraded runner is `make release-local`. It uses
only disposable local D1 state, keeps generated output outside the checkout, and
reports missing PDF/QR parsers as gaps rather than passes. The latest run completed
with `ok: true`, 17 checks, zero failures, and zero gaps for the upgraded case; the
combined run passed the same gates for both fresh and upgraded databases.

## Owner go/no-go conditions

Go only after the owner records the deployed Worker URL, Cloudflare account/plan,
D1 ID, migration state, private backup checksum, peak-day CPU/request/read/write/
storage headroom, and support/recovery owner. The owner must also restore a full
backup into an empty isolated database, compare counts/FKs/counters/snapshots/
money totals, revoke restored sessions, verify real UPI settlement, test physical
A4/thermal output and installed-device upgrades, and obtain accounting approval.

Do not weaken PBKDF2 to fit a quota. Do not run local seed/reset/audit helpers
against a remote or production database. CSV exports are business extracts, not
full backups. A local pass is not a remote recovery or settlement pass.

## Handover links

- [`auth-permissions.md`](auth-permissions.md): current auth, route, and removal checks.
- [`CAPACITY.md`](CAPACITY.md): current performance evidence and owner capacity model.
- [`HANDOVER.md`](HANDOVER.md): owner/shopkeeper operational handover.
- [`SHOPKEEPER_GUIDE.md`](SHOPKEEPER_GUIDE.md): day-to-day workflow.
- [`GO_LIVE_CHECKLIST.md`](GO_LIVE_CHECKLIST.md): sign-off checklist.
- [`DATA_RESET_PLAN.md`](DATA_RESET_PLAN.md): disposable inventory, retention rules,
  review gate, and future owner-approved production cutover procedure.
- [`audit-history/PRODUCTION_READINESS-2026-10-19.md`](audit-history/PRODUCTION_READINESS-2026-10-19.md): prior detailed audit evidence.
