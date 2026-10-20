# Production readiness — 19 October 2026

## Latest verdict: LOCAL CUSTOMER-SEARCH READINESS PASS — OWNER CHECKS OPEN

The local logo and customer-search fixes are **PASS for the recorded disposable-DB runs**. It is not a production approval. The release remains **NO-GO** until the owner establishes the actual Cloudflare plan, proves the login/password budget under the enforced Workers Free CPU limit, performs remote recovery and settlement checks, and signs off the operational runbook.

## v1.4.3-search — latest local evidence

Migration **0008_customer_search.sql** follows the existing 0007 logo migration. Shop logos remain append-only assets; new sales snapshot an immutable `logo_asset_id`, detail resolves `shop_logo_data_url`, and user-scoped offline caches retain the resolved payload. Legacy inline-logo snapshots and older cached payloads still render. Updating/clearing/reuploading a shop logo never changes an earlier invoice. Customer tokens backfill all existing customers and create/edit rewrites tokens in the same batch as the customer row. Name words and phone prefixes use token primary-key ranges; Sales retains name/phone/invoice scope and Home retains name/invoice scope. New uploads target <40 KiB after aspect-preserving 300 px-wide PNG/WebP processing; the hard cap is 150 KiB **decoded image bytes**. PBKDF2 remains 100,000; no remote deployment/database was touched.

Two distinct local paths were exercised on Node 26.0.0 / Wrangler 4.149.0:

- **Fresh:** 0001–0008, then `scripts/dev-only/seed.sql`, empty-user setup, and the full API/browser/offline/search suite at local port 8925.
- **Upgrade:** existing 0001–0007 DB with data/admin; apply 0008, retain old data/user (no reset), reuse the existing synthetic admin, and run the same full API/browser/offline/search suite at local port 8924. 0007 assets retain NULL hashes and exact-image deduplication; 0008 backfills tokens. Legacy invoices remain unaffected.

| Current check | Actual result |
|---|---|
| Unit suite / TypeScript / production build + Wrangler dry-run | **40 files / 290 tests**, both TS projects and build PASS |
| API flow, each database | **23/23 groups**; fresh setup versus upgraded closed setup/existing admin |
| Route permission matrix, each database | **174/174**, including unauthenticated 401, keeper 403, admin 200 for new shop-detail GET |
| Baseline browser | **51/51 on each DB**, 360/768/1280, QR/PDF/console/asset identity |
| Logo-specific browser | **6 fresh + 8 upgraded logo/viewport combinations**, 360/1280: 40 KiB PNG, 150 KiB PNG, resized transparent upload; upgraded run also includes the retained pre-0007 invoice |
| Logo PDFs | **42 parsed PDFs**: print, online Share, and genuinely offline Share for every combination; each one 360×504 pt page and actually paints an image |
| Logo cache / offline | Resolved bytes cached; offline invoice reload and in-app sale detail pass; legacy cache with the new resolved field removed still renders from its embedded image |
| Upload/settings | 600×200 transparent PNG becomes 300×100, under 40 KiB; alpha retained; invalid upload gives inline alert + toast and preserves old image. Metadata-only save and settings refresh retain logo; reselecting current shop does not clear preview |
| Local asset measurement | **31 assertion groups**, dedupe, original resolved bytes, old-invoice immutability, reference-only snapshots, decoded cap/rejection, ten populated list/search/history/report probes without images/snapshots, UPDATE/DELETE triggers |
| Validation / money / concurrent writes / security, each DB | **32 invalid cases**, **10 sales / 230 exact-paisa comparisons**, 20 gap-free parallel creates and duplicate UUID test; parallel balances **201 + 422**; **8/8 security** |
| Offline wizard retries, each DB | Unpaid and paid modes both pass: genuine offline reload, delivery date/UUID restored, one server sale, respectively zero payments or one 5000-paise payment |
| Customer token semantics, each DB | Awkward punctuation, first/surname prefixes, multiple words, mixed case, phone prefix, exact last-four, minimums, create/edit rewrite and Home phone exclusion pass |
| Customer search plans at 50k/20k | Before: `SCAN customers`, ~20,000 rows; after: token PK range, 20 name-token rows/20 customer joins or 2 last-four rows/2 joins; Sales uses `idx_sales_customer` |
| D1 debug headers | Flagged admin receives summed headers; default and shopkeeper responses omit them; scope tests pass. Real values still require staging Worker metadata |
| Lost-admin hash utility | Exact app PBKDF2 format, hidden/piped input, app `verifyPassword` round-trip pass; no DB access |
| Cleanup | Docker files removed; seed fixtures moved to `scripts/dev-only/` with local-only first-line guard; npm seed commands explicitly use `--local` |
| Deletion cleanup, each database | Shop/assignment/counter removed; prior audit retained; deletion audit recorded |

The API lockout test intentionally blocked the synthetic IP; only those disposable DBs' `login_attempts` rows were cleared before browser checks. An initial browser timeout/429 was test sequencing, not a disabled security policy. Logo tests caught and repaired a real active-shop-reselection preview reset. A test's offline hard navigation was changed to an in-app route transition for cached sale detail; offline **invoice reload** and offline PDF generation remain genuine disconnected checks. No screenshots/recordings/traces or committed PDF/image/DB/private fixtures were used.

### Storage correction and reproducibility

The previous 114-byte logo conclusion is **invalid**: real 40/150 KiB PNGs duplicated **56,320,000 / 205,156,352 extra allocated bytes per 1,000 invoices** before this fix. Fresh new snapshots are **531 bytes** and sales-row values **932 bytes** for either real image; shared-asset images remain outside them. With 0008 token storage included, full from-scratch FK-valid realistic datasets measure **5,385.0112 incremental bytes/sale**, with estimated storage-only years **50.7 / 16.9 / 8.4 / 4.2** at 50/150/300/600 daily sales for either logo profile. Before 0008, customer lookup examined ~20,000 rows/search; after, the measured `family` prefix examines 20 token rows and joins 20 customers. See [`LOGO_STORAGE.md`](LOGO_STORAGE.md), [`CUSTOMER_SEARCH.md`](CUSTOMER_SEARCH.md), and [`CAPACITY.md`](CAPACITY.md) for exact methods and limits. Historical 1k/10k capacity inputs had dangling synthetic customer/Rx references; their timings are retained only as historical observations, not a realistic current release benchmark.

Use the local setup below, then `node scripts/readiness-logo.mjs` with `READINESS_FIXTURE` and `READINESS_PDFJS_MODULE`. For an upgrade run, supply `READINESS_LEGACY_SALE_ID` for an actual retained embedded-logo invoice. `readiness-api.mjs` accepts **both** `READINESS_EXISTING_ADMIN_USERNAME` and `READINESS_EXISTING_ADMIN_PASSWORD` for a disposable upgraded DB; it verifies setup remains closed instead of resetting users. Never use real accounts/data. The storage harness defaults to from-scratch tracked migrations and needs only `CAPACITY_SYNTHETIC_ONLY=1 CAPACITY_COPY_DIR="$RUN" node scripts/capacity-logo-storage.mjs`.

**Still NOT TESTED:** enforced Workers Free login CPU/account quotas, D1 `rows_read`/`rows_written`/`size_after`, real phone share sheets/physical devices/printers, actual UPI settlement, remote backup/restore and lost-admin recovery, and accountant/owner sign-off. Local PDF/latency/storage results do not close those checks.

## Historical final-audit / v1.4.1-perf evidence

The detailed results below are retained from earlier releases, including their earlier asset hashes, counts, and migration paths. They are not substituted for the latest customer-search evidence above.

The 5×7 pagination failure is resolved. The latest browser rerun has **51/51 passing groups**, including the original **38/38**, selected-logo strip checks at 360/768/1280, GST and non-GST one-page print PDFs, actual Share invoice PDF downloads, simulated native-share cancellation, and served-asset identity. At 360/768/1280, a **two-item Lens/Frame bill with Rx and a ₹50 advance against a ₹218 total** prints on **one 360×504 pt page**. Live print content is **435×629.72 px** within the **117×167.8 mm** content budget, using readable **8.5 pt Inter** body text. Downloaded vector PDFs also pass invoice text, ₹, filename, and exact “PDF saved.” toast checks.

The latest fresh-DB API flow is **22/22**, its permission matrix is **171/171**, validation contracts are **32/32**, search scopes and parallel invoice allocation/balance payment tests pass, both offline retry modes pass with delivery-date draft restoration, and security is **8/8**. The same suite passed on an upgraded database after applying `0006_perf.sql`. Earlier boundary **6/6**, money **10 sales / 230 exact-paisa comparisons**, and deletion cleanup/history preservation results are retained. The local capacity study is recorded separately in [`docs/CAPACITY.md`](CAPACITY.md); it is directional and not a Free-plan measurement.

**Free-plan CPU remains OPEN.** The earlier isolated staging login probe measured **31–47 ms CPU** (12 successful logins, 11 CPU samples, no observed 1102). The account plan was not established. Those observations do not demonstrate operation under an enforced Workers Free CPU limit. No new remote deployment or CPU measurement was performed.

## Scope and evidence

- Runtime: macOS arm64, Node **26.0.0**, Wrangler **4.149.0**, Playwright **1.64.1**.
- Fresh disposable local D1: migrations **0001_init.sql**, **0002_phase8_indexes.sql**, **0003_final_fixes.sql**, **0004_invoice_v2.sql**, **0005_phone2.sql**, and **0006_perf.sql**, followed by `scripts/dev-only/seed.sql`. The performance rerun also used a separate upgraded DB that had existing shops/catalog data and an old sale/payment before `0006_perf.sql`; the cache backfill reconciled that old sale before the DB was reset for the full readiness flow. Setup created the first user; `scripts/dev-only/seed-auth.sql` was not used.
- Isolated temporary Wrangler config and explicit `--var SETUP_TOKEN:<private-token>`; existing local DB/config preserved and `.dev.vars` never loaded by the rerun commands.
- Local URL **http://127.0.0.1:8897**, inspector **9397**. All persistence, private synthetic credentials, fixtures, and raw logs are under the run's private **`$RUN`** directory, outside git. No audit scripts, screenshots, recordings, traces, or saved browser profiles were added.
- Earlier fixture drift was corrected: removed HSN response field, malformed JSON now returning validation 422, and the renamed “Categories & lenses” settings tab. This run also creates two active brand logos, verifies omitted-vs-explicit ordered logo snapshots, carries a validated delivery date through the wizard draft and POST, and checks both GST and non-GST print PDFs. The toast assertion checks the direct message text separately from its Dismiss button; the exact expected message remains “PDF saved.”. The strengthened print fixture has two items and retains all quantity, tax, payment, Rx, and footer content.

PASS applies only to the recorded run and described check. **The latest browser, offline, and security scripts exit zero; the retained boundary result is from its recorded run. NOT TESTED is not a pass.**

| Check | Latest evidence | Result |
|---|---|---|
| Fresh database | All eight migrations succeed; `scripts/dev-only/seed.sql` executes two statements; setup open → 201 → second setup 404 | PASS |
| Upgraded database | Existing 0001–0007 local data → `0008_customer_search.sql`; token backfill, search writes, and reconciliation pass; full suite rerun | PASS |
| API flow | `node scripts/readiness-api.mjs`: **23/23 groups** | PASS |
| Permission matrix | `readiness-matrix.mjs`, executed by API script: **174/174 expected = actual**, including shop-detail, brand-logo, lens, and rename/hide/reorder cases | PASS |
| Category/lens permissions | Keeper creates and renames; hide and reorder return 403; admin visibility/order changes read back | PASS |
| Current input contract | Positive sale fixtures omit item `name`/`hsn`; each removed field is rejected with 422; lens name survives sale read-back. Digits in person/shop names and invalid invoice prefix return 422 | PASS |
| Validation contract matrix | `node scripts/readiness-validation.mjs`: **32/32** invalid-contract assertions; field-bearing validation errors retain field details; invalid shop assignment is `422 INVALID_SHOP_ASSIGNMENT`; unknown sale shop is `404 SHOP_NOT_FOUND` | PASS |
| Invoice-v2 sale snapshots | Delivery date is accepted, returned, and retained through offline draft retry; omitted `logo_ids` snapshot active logos in sort order, explicit ordered IDs are preserved, invalid IDs return 422, and explicit `[]` remains empty | PASS |
| Password confirmation | Change/reset reject missing/mismatched `confirm_password` with 422; valid change/login and reset/login succeed; reset revokes prior keeper session; short keeper password rejected | PASS |
| Refund/cancel | Keeper 403; missing or two-character refund note 422; valid noted refund and admin cancellation succeed | PASS |
| Auth, IDOR, retry, reporting | Cookie flags; cross-shop denials; shared-customer history filtering; sale/payment UUID replay; overpayment 422; invoice counters; cash 9800 + UPI 2000 − refund 100 = net 11700 | PASS |
| Login lockout | Five invalid logins 401, sixth 429; shared-IP key exercised. Login-attempt rows cleared only in the disposable DB for subsequent checks | PASS / limited |
| Money oracle | Recorded `node scripts/readiness-money.mjs`: **10 sales / 230 exact-paisa comparisons**, seed 1729; inclusive/exclusive/non-GST, interstate, multi-line amount/percent discounts and rounding | PASS |
| Security | `node scripts/readiness-security.mjs`: **8/8**; page/API/error headers, CSRF cases, exact sanitized malformed-JSON 422 response, bound SQL-injection probes | PASS |
| Deletion | Recorded `node scripts/readiness-delete.mjs`: shop/assignment/counter removed; prior audit retained with null shop FK; deletion audit present | PASS |
| Browser baseline | **51/51** at 360/768/1280; Lens/Rx, decoded QR amount/VPA/payee, cash balance, GST/non-GST content with no HSN, settings, overflow, action targets, zero runtime/console errors | PASS |
| 5×7 print PDFs | **6/6**: GST and non-GST fixture print checks; in-memory Chromium PDFs (`preferCSSPageSize`) are **one 360×504 pt page** at every width, with exact dimensions and conditional GST/HSN assertions; selected brand-logo strip is present when IDs exist | PASS |
| Share invoice download fallback | New **3/3**: file-sharing capability forced unavailable; real browser download, `%PDF-` bytes, invoice-derived filename, one 360×504 pt page, invoice/customer/lens/Rx/totals text, ₹, exact “PDF saved.” message; lazy PDF/font/library loading | PASS |
| Native-share cancellation | New **3/3**: mocked `navigator.canShare/share`, actual generated PDF file passed to mock, `AbortError` causes no download, success/error toast, or console/runtime error | PASS — API simulation only |
| Served asset identity | New **1/1**: entry HTML and JS/CSS hashes stable before/after; actual browser response hashes match at all widths | PASS |
| Extended browser total | `node scripts/readiness-browser.mjs`: **51 PASS / 0 FAIL / 51 total** | PASS |
| Search scope | `node scripts/readiness-search-scopes.mjs`: Sales searches name/phone/invoice; Home searches name/invoice and excludes phone | PASS |
| Concurrent invoice/idempotency | `node scripts/readiness-concurrency.mjs`: 20 parallel creates receive unique consecutive sequences; duplicate UUID submission leaves one sale row | PASS |
| Parallel balance payments | `readiness-concurrency.mjs`: two 9800-paise balance attempts on the same 9800-paise balance return exactly one 201 and one 422; cached paid total is correct | PASS |
| Session write budget | `src/lib/session.test.ts`: normal GET performs no session UPDATE; refresh occurs at 15 minutes; revoked/expired sessions remain rejected; local HTTP reruns report `normalGetWrites: 0` | PASS |
| Paid cache reconciliation | `scripts/reconcile-paid.mjs` on fresh/upgrade local DBs: all sales match the payment ledger; refund, cancel, first payment, balance and backfill paths exercised | PASS |
| Boundaries | Recorded `node scripts/readiness-boundaries.mjs`: **6/6**; scoped offline invoice, cross-user cached invoice/detail denial, visible desktop fields, unsaved-settings guard, exactly one winner and one 409 in parallel last-active archive | PASS |
| Offline unpaid retry | Latest `node scripts/readiness-offline.mjs`: online and genuinely offline reload, delivery date restored, identical UUID on failed/retried requests, exactly one sale and zero payments | PASS |
| Offline paid retry | Latest `READINESS_PAID_RETRY=1 node scripts/readiness-offline.mjs`: pending advance and delivery date survive offline reload; identical sale UUID, exactly one sale and one 5000-paisa payment | PASS |
| Free-plan CPU/account plan | Historical 31–47 ms CPU only; enforced plan unverified | OPEN / NOT TESTED in this rerun |
| Production recovery, actual UPI settlement, physical printing/devices, accountant approval | Require owner environment and sign-off | NOT TESTED |

### Integration checks for this checkout

The full unit suite and production build ran once. The invoice-v2 focused tests, both TypeScript projects, and the final browser checks passed against the built assets.

| Check | Actual result |
|---|---|
| TypeScript | `npm run typecheck` — Worker and web projects **PASS** |
| `npm test` | **40 files / 290 tests PASS** |
| Focused invoice-v2 checks | `npm test -- --run src/routes/invoice-v2.test.ts shared/invoiceModel.test.ts web/src/lib/form-schemas.test.ts` — **3 files / 19 tests PASS** |
| `npm run build` | **PASS**, reported main `index-DtzaMOHP.js`, CSS `index-Bcr8buFQ.css`; served hashes are identified below |

### Actual latest served assets

The latest browser run records **2026-10-19T05:02:31.808Z–05:02:46.130Z** (**19 October, 10:32:31–10:32:46 IST**). Main HTML, JS, and CSS were fetched and SHA-256 checked before/after; actual browser response bytes matched at every viewport. The readiness output also records hashes and request times for lazy chunks.

| Asset | SHA-256 |
|---|---|
| `index-DtzaMOHP.js` (591996 bytes) | `ca5ff7ec6e3ec4dec6472353af66588375971785192bdb5d3b8253dd39369676` |
| `index-Bcr8buFQ.css` (38825 bytes) | `0517201dafa1ce2a21a7980850dc3f9ed5c599174d3ffca87454acc0241f64cc` |
| `invoice-pdf-DsJ3AdI_.js` (includes embedded font) | `0f37ce3f57e68b06b64cd187b0e1aae19313c39cb36bf606ec9f57f52c9422ae` |
| `jspdf.es.min-B7IDiQtO.js` | `5dd4cbd37564ad69f9c5a1437e82d63c8360ea6bd2ba46b9aa837e7142f46eae` |

The final integration build served these exact asset bytes; earlier asset versions do not substitute for this rerun.

### Verified 5×7 print repair

- **Measured cause:** at the physical print-content width, the original two-item/Rx/advance layout was **747.4 px high**, exceeding the **626.6 px** budget. Resetting the screen's `100vh` minimum alone still produced two pages; 8 pt text alone was still **677.9 px**. Totals, balance/payment, Rx, and section spacing required compaction.
- **Focused correction:** only 5×7 rules inside `@media print` in `web/src/styles/input.css`: 117 mm maximum content width, zero screen/article minimum heights, 8.5 pt / 1.25 body, Satoshi display headings, tighter padding/gaps, and visible overflow for longer bills. Existing 5 mm `@page` margins remain. This repair does not change A4/thermal rules or remove any invoice content.
- **Text extraction:** readiness assertions normalize Chromium’s current private-use mapping for tabular Inter digits before checking invoice text; GST and non-GST wording remains conditional and HSN remains absent. Exact PDF dimensions, amounts/₹, item names, quantity/tax labels, payment, Rx columns, and footer pass without screenshots or saved PDF evidence.
- **Final evidence:** all three screen widths produce one 5×7 page for both GST and non-GST checks; live content is **435×629.72 px**, all sections visible, and parsed PDF pages are exactly **360×504 pt**. No scaling, omitted sections, removed assertions, screenshots, or saved PDF evidence were used.

Native-share cancellation is **only an API simulation**. A real phone share sheet, user-activation behavior, recipient app, physical printer, and settlement remain NOT TESTED.

## Performance-pass result

The performance pass changed the verdict from “local readiness with an unbounded-history risk” to **local performance targets pass with documented search/quota risks**:

- Authenticated GETs no longer update `sessions` on every request. Sliding expiry refreshes only when `last_seen_at` is at least 15 minutes old. PBKDF2 remains unchanged at 100,000 iterations.
- Sales list now limits the indexed sales page before joining customer/shop data and computes payment totals only from the bounded page. Digit-only invoice search uses the shop/sequence index; text/substring search remains intentionally bounded by the shop index but can scan the shop's range.
- Day/Home date paths use UTC boundaries derived from IST dates. Day payments use `idx_payments_date` followed by sale primary-key lookups. Customer history is limited to 25 rows plus an indexed cursor/header aggregate.
- `sales.paid_paise` was added and backfilled in `0006_perf.sql`; payments remain the source of truth. Sale creation, balance payment, and refund update the cache in the same atomic batch. The active-unpaid partial index powers Home dues and the current due-report path. `scripts/reconcile-paid.mjs` is read-only and found zero mismatches in the fresh and upgraded local runs.
- A realistic local dataset at 1,000 / 10,000 / 50,000 sales passed the core timing target: 50,000-sale p95 stayed below 2× 1,000-sale p95 for Home total, Home dues, Sales list, and Day report. See [`docs/CAPACITY.md`](CAPACITY.md) for all p50/p95 values, estimated plans/scans, quota formulas, and remaining substring-search risk.
- Historical snapshot measurement used a **114-byte placeholder image**: **656 bytes** for `shop_snapshot`, **181 bytes** for `customer_snapshot`, and **1,334 bytes** for the textual row. **The conclusion that real inline logos needed no asset change was invalid and is superseded by v1.4.2-logo above.** Brand logos remain referenced by ordered `logo_ids`.

The fresh full rerun and the upgraded full rerun each passed the API flow, matrix, money, validation, search scopes, concurrency, browser (51/51), offline unpaid/paid, security, boundaries, deletion, and toast checks. The fresh browser rerun initially exposed a missing local fixture seed; after running the documented `scripts/dev-only/seed.sql`, the final fresh browser result was 51/51. No screenshots were used.

## Findings and classifications

| Finding | Classification | Disposition |
|---|---|---|
| Validation script originally required field details for every 422 | Harness contract mismatch, not an application defect | The assertion now distinguishes field validation from `INVALID_SHOP_ASSIGNMENT`; the contract suite is 32/32. |
| Unknown `shop_id` on sale creation returns `404 SHOP_NOT_FOUND`, not 422 | Correct resource-existence response | The assertion now records the documented 404 code; no application change was made to hide the distinction. |
| Free-plan CPU and account plan are not proven | Release blocker | Owner-only deployed measurement required; PBKDF2 remains at 100,000 iterations and was not weakened. |
| Local D1 capacity meta lacks `rows_read`, `rows_written`, and `size_after` | Measurement gap | Local results are in [`docs/CAPACITY.md`](CAPACITY.md); exact quota planning remains owner-only. |
| Earlier audit prose said “all four migrations” | Documentation drift, not missing migration | The recorded `fresh`, `final`, `final2`, and `upgrade` local D1 metadata all showed `0005_phone2.sql`; this report now lists `0001`–`0006` explicitly. |
| `scripts/dev-only/seed.sql` and `scripts/dev-only/seed-auth.sql` are tracked | Controlled fixture exposure | They contain disposable synthetic local fixtures, not credentials or customer data; never run them remotely. Remove or replace with a clearly non-production fixture policy before a customer handoff if the client requires a fixture-free repository. |
| No safe self-service lost-admin reset exists | Operational gap | README documents escalation and Cloudflare-controlled recovery; owner must approve and rehearse a private recovery procedure. |

## Client scenarios

| Scenario | Evidence | Status |
|---|---|---|
| Admin creates a shopkeeper and limits access to assigned shops | API permission matrix, IDOR checks, route matrix | PASS locally |
| Shopkeeper creates a customer and a sale with cash/UPI, advance, Rx, delivery date, and invoice snapshot | API, browser, PDF, offline unpaid/paid retry suites | PASS locally |
| A repeated network submission does not duplicate a sale or payment | Offline retry and parallel UUID tests | PASS locally |
| Admin reads reports, dues, exports, cancels, and refunds | API/reporting/security suites | PASS locally |
| Catalog rename does not rewrite an old invoice | Snapshot/read-back assertions | PASS locally |
| Customer opens the app on a phone and prints/shares a bill | 360/768/1280 browser and vector-PDF checks | PASS locally; physical device/printer not tested |
| UPI payment actually settles | QR construction and decoded amount/VPA/payee only | NOT TESTED |
| Production can be restored after data loss | Local upgrade-path only; no production-sized recovery | NOT TESTED |

## Go / no-go criteria

### Go only when all are true

1. `npm test`, `npm run typecheck`, `npm run build`, and `npx --no-install wrangler deploy --dry-run` pass on the release commit.
2. The owner records the deployed Worker URL, Cloudflare account/plan, D1 database ID, migration state, and a private backup checksum.
3. Valid and invalid login probes pass under the actual enforced Free-plan CPU limit with no 1102 errors; the measured PBKDF2 iteration count is recorded privately and in the release notes.
4. The owner records peak-day request, CPU, D1 read/write, and storage headroom using a representative bill and traffic mix.
5. UPI settlement, physical print formats, device/PWA upgrades, accountant tax approval, user assignments, and daily reconciliation are signed off.
6. A separate empty-database restore rehearsal passes, including counts, FK checks, invoice counters, snapshots, money totals, session revocation, and an isolated billing smoke test.

### No-go if any are true

- The account plan or deployed database is unknown.
- Free-plan CPU is inferred from local timing or historical staging rather than measured under enforcement.
- A backup has not been exported and restored into an isolated empty database.
- The owner cannot explain lost-admin recovery, SETUP_TOKEN rotation, or who owns deployment/support.
- Physical settlement or print requirements are assumed from QR/PDF assertions alone.

## Documentation and dependency audit

- Client setup, local run, tests, deploy, export/backup, restore rehearsal, adding a shop, setup-token deletion, and lost-admin escalation are in the root [`README.md`](../README.md). A lost-admin reset remains intentionally owner-controlled rather than an undocumented production SQL recipe.
- Runtime reproducibility is pinned with `.nvmrc`, `package-lock.json`, and `.dev.vars.example`. No absolute workstation path or secret is in these files.
- Runtime dependencies in `package.json` not named individually in `docs/AGENT.md` are `@fontsource-variable/inter`, `jspdf`, `lucide-react`, `react`, `react-dom`, and `react-router-dom`; `blazefw`, `qrcode`, and `zod` are named by the stack document. Development dependencies are the expected TypeScript/Vite/Tailwind/Vitest/Playwright/Wrangler toolchain and React/Workers types.
- `npm audit --omit=dev` reported **0 vulnerabilities** in the recorded run. The tracked-file scan found no private keys, AWS keys, GitHub tokens, database dumps, SQLite files, or `.dev.vars`; the local `.dev.vars` is ignored. Generic fixture/config pattern matches were not confirmed secrets.
- No root README existed at the start of this audit; it is now present. No screenshots, recordings, traces, customer fixtures, private credentials, or local database files were added.

## Reproduce the local rerun

Use a **new** persistence directory for each full API run. Keep the temporary config beside an empty env file outside the repository. Its Worker entry, assets, and migration paths point to this checkout; use a distinct synthetic D1 identifier. Do not copy secrets or the existing development configuration into it. For final browser verification, finish the integration build first and record the served asset URLs/hashes and build provenance.

```sh
# T is the approved temporary-work directory; RUN is a new private directory below T.
# CFG="$RUN/wrangler.toml" is the isolated config; EMPTY_ENV="$RUN/empty.env" is empty.
export DBSTATE="$RUN/db-final"
export READINESS_FIXTURE="$RUN/fixture-final.json"
export READINESS_URL=http://127.0.0.1:8897
export READINESS_WRANGLER_CONFIG="$CFG"
export WRANGLER_SEND_METRICS=false
export WRANGLER_LOG_PATH="$RUN/wrangler.log"
export TMPDIR="$RUN"
# READINESS_SETUP_TOKEN is generated privately for this local run.
npx --no-install wrangler d1 migrations apply DB --local --config "$CFG" --persist-to "$DBSTATE"
npx --no-install wrangler d1 execute DB --local --config "$CFG" --persist-to "$DBSTATE" --file=scripts/dev-only/seed.sql
npx --no-install wrangler dev --local --config "$CFG" --persist-to "$DBSTATE" --env-file "$EMPTY_ENV" --var "SETUP_TOKEN:$READINESS_SETUP_TOKEN" --port 8897 --inspector-port 9397 --ip 127.0.0.1

# In another terminal with the same environment; fixture/output must stay private:
READINESS_OUTPUT="$RUN/api-final.json" node scripts/readiness-api.mjs
# Lockout intentionally blocks this synthetic local IP. Reset ONLY the disposable DB:
npx --no-install wrangler d1 execute DB --local --config "$CFG" --persist-to "$DBSTATE" --command "DELETE FROM login_attempts"
# After the final integration build is complete and its asset identity is recorded:
npm install --prefix "$RUN/pdf-tools" --no-audit --no-fund --save-exact pdfjs-dist@5.4.296
npm install --prefix "$RUN/qr-tools" --no-audit --no-fund --save-exact jsqr@1.4.0
export READINESS_JSQR_MODULE="$RUN/qr-tools/node_modules/jsqr/dist/jsQR.js"
export READINESS_PDFJS_MODULE="$RUN/pdf-tools/node_modules/pdfjs-dist/legacy/build/pdf.mjs"
READINESS_OUTPUT="$RUN/browser.json" node scripts/readiness-browser.mjs
node scripts/readiness-offline.mjs
READINESS_PAID_RETRY=1 node scripts/readiness-offline.mjs
READINESS_URL="$READINESS_URL" READINESS_FIXTURE="$READINESS_FIXTURE" node scripts/readiness-validation.mjs
READINESS_URL="$READINESS_URL" READINESS_FIXTURE="$READINESS_FIXTURE" node scripts/readiness-search-scopes.mjs
READINESS_URL="$READINESS_URL" READINESS_FIXTURE="$READINESS_FIXTURE" node scripts/readiness-concurrency.mjs
node scripts/readiness-security.mjs
```

The matrix is genuinely called by the API flow; running its module by itself performs no assertions. It now covers **58 request scenarios × three callers = 174 checks**, including shop-detail GET, logout and brand-logo routes. A 422 on an empty body proves that authorization reached validation; successful writes are covered separately. Browser checks require available Playwright Chromium. QR decoding uses temporary **jsqr@1.4.0**; without the decoder the script explicitly reports that assertion NOT TESTED. Print PDF buffers and downloaded PDF streams are parsed in memory with temporary **pdfjs-dist@5.4.296**, without screenshots or saved PDF evidence. Browser-managed temporary downloads are deleted; fixtures and raw logs stay private outside git.

## Open release condition and owner checks

1. **Free-plan login budget:** establish the actual Cloudflare plan, repeat valid/invalid logins under enforced limits, and measure realistic peak-day CPU/D1 usage. Do not weaken password hashing to obtain a pass. Historical staging resources were `optical-pos-readiness-20261014` (Worker/D1), not the client deployment; their present state and cleanup were not checked in this rerun.
2. **UPI and printing:** verify each real VPA/payee and receipt in merchant banking apps; test full/advance/balance amounts and physical A4/thermal bills. QR decoding and browser print-media content do not prove settlement or physical output.
3. **Devices/accounting:** validate installed PWA upgrades and shared-device offline workflows on actual hardware. Obtain accountant approval for tax rates/state split, inclusive/exclusive pricing, discounts, rounding, invoice numbering, historical invoices and refund/cancel wording. Current sale input has no HSN field.
4. **Access/handover:** create individual keeper accounts with intended assignments, configure/read back shop identity and invoice/payment settings, train retries against the original sale, and reconcile daily cash/UPI/refunds/dues. Record deployment and support/recovery ownership privately.
5. **Backup/recovery:** CSV exports are business extracts, **not a full database backup**. An authorized operator should export SQL privately, record release/migration state and counts, and restore into a separate **empty** recovery database first (do not apply schema migrations before importing a full dump). Compare relational counts/FKs, counters, invoice snapshots and money totals; revoke restored sessions and rehearse isolated access/billing before an approved cutover. No production-sized recovery or remote Time Travel restore was performed. Earlier D1 `PRAGMA integrity_check` was denied and is not a pass.

No production deployment or unconditional release/Free-plan approval is implied by this local evidence.
