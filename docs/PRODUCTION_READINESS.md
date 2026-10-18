# Production readiness — 19 October 2026

## Latest verdict: LOCAL READINESS PASS — FREE-PLAN CPU CONDITION OPEN

The 5×7 pagination failure is resolved. The latest browser rerun has **48/48 passing groups**, including the original **38/38**, all three print checks, actual Share invoice PDF downloads, simulated native-share cancellation, and served-asset identity. At 360/768/1280, a **two-item Lens/Frame bill with Rx and a ₹50 advance against a ₹218 total** prints on **one 360×504 pt page**. Live print content is **434.6×568.5 px** within the **115×165.8 mm** content budget, using readable **8 pt Inter** body text. Downloaded vector PDFs also pass invoice text, ₹, filename, and exact “PDF saved.” toast checks.

The latest boundary **6/6**, both offline retry modes, and security **8/8** pass. Earlier fresh-DB **API 21/21, matrix 162/162, money 10 sales / 230 exact-paisa comparisons, and deletion cleanup/history preservation** results are retained; those backend suites were not rerun in this latest browser-focused pass.

**Free-plan CPU remains OPEN.** The earlier isolated staging login probe measured **31–47 ms CPU** (12 successful logins, 11 CPU samples, no observed 1102). The account plan was not established. Those observations do not demonstrate operation under an enforced Workers Free CPU limit. No new remote deployment or CPU measurement was performed.

## Scope and evidence

- Runtime: macOS arm64, Node **26.0.0**, Wrangler **4.149.0**, Playwright **1.64.1**.
- Fresh disposable local D1: migrations **0001_init.sql**, **0002_phase8_indexes.sql**, **0003_final_fixes.sql**, followed by the two statements in **scripts/seed.sql**. Setup created the first user; `seed-auth.sql` was not used.
- Isolated temporary Wrangler config and explicit `--var SETUP_TOKEN:<private-token>`; existing local DB/config preserved and `.dev.vars` never loaded by the rerun commands.
- Local URL **http://127.0.0.1:8803**, inspector **9303**. All persistence, private synthetic credentials, fixtures, and raw logs are under the approved temporary-work directory, outside git. No audit scripts, screenshots, recordings, traces, or saved browser profiles were added.
- Earlier fixture drift was corrected: removed HSN response field, malformed JSON now returning validation 422, and the renamed “Categories & lenses” settings tab. The corrected API run used another newly created persistence directory. The toast assertion checks the direct message text separately from its Dismiss button; the exact expected message remains “PDF saved.”. The strengthened print fixture has two items and retains all quantity, tax, payment, Rx, and footer content.

PASS applies only to the recorded run and described check. **The latest browser, boundary, offline, and security scripts exit zero. NOT TESTED is not a pass.**

| Check | Latest evidence | Result |
|---|---|---|
| Fresh database | All three migrations succeed; `seed.sql` executes two statements; setup open → 201 → second setup 404 | PASS |
| API flow | `node scripts/readiness-api.mjs`: **21/21 groups** | PASS |
| Permission matrix | `readiness-matrix.mjs`, executed by API script: **162/162 expected = actual**, including lens routes and separate rename/hide/reorder cases | PASS |
| Category/lens permissions | Keeper creates and renames; hide and reorder return 403; admin visibility/order changes read back | PASS |
| Current input contract | Positive sale fixtures omit item `name`/`hsn`; each removed field is rejected with 422; lens name survives sale read-back. Digits in person/shop names and invalid invoice prefix return 422 | PASS |
| Password confirmation | Change/reset reject missing/mismatched `confirm_password` with 422; valid change/login and reset/login succeed; reset revokes prior keeper session; short keeper password rejected | PASS |
| Refund/cancel | Keeper 403; missing or two-character refund note 422; valid noted refund and admin cancellation succeed | PASS |
| Auth, IDOR, retry, reporting | Cookie flags; cross-shop denials; shared-customer history filtering; sale/payment UUID replay; overpayment 422; invoice counters; cash 9800 + UPI 2000 − refund 100 = net 11700 | PASS |
| Login lockout | Five invalid logins 401, sixth 429; shared-IP key exercised. Login-attempt rows cleared only in the disposable DB for subsequent checks | PASS / limited |
| Money oracle | `node scripts/readiness-money.mjs`: **10 sales / 230 exact-paisa comparisons**, seed 1729; inclusive/exclusive/non-GST, interstate, multi-line amount/percent discounts and rounding | PASS |
| Security | `node scripts/readiness-security.mjs`: **8/8**; page/API/error headers, CSRF cases, exact sanitized malformed-JSON 422 response, bound SQL-injection probes | PASS |
| Deletion | `node scripts/readiness-delete.mjs`: shop/assignment/counter removed; prior audit retained with null shop FK; deletion audit present | PASS |
| Browser baseline | Original **38/38** at 360/768/1280; Lens/Rx, decoded QR amount/VPA/payee, cash balance, GST/non-GST content with no HSN, settings, overflow, action targets, zero runtime/console errors | PASS |
| 5×7 print | **3/3**: two-item Lens/Frame + Rx + advance; in-memory Chromium PDF (`preferCSSPageSize`) is **one 360×504 pt page** at every width; actual DOM dimensions/min-height/fonts and PDF invoice number, quantity/tax, payment, Rx, total/₹ and footer text verified | PASS |
| Share invoice download fallback | New **3/3**: file-sharing capability forced unavailable; real browser download, `%PDF-` bytes, invoice-derived filename, one 360×504 pt page, invoice/customer/lens/Rx/totals text, ₹, exact “PDF saved.” message; lazy PDF/font/library loading | PASS |
| Native-share cancellation | New **3/3**: mocked `navigator.canShare/share`, actual generated PDF file passed to mock, `AbortError` causes no download, success/error toast, or console/runtime error | PASS — API simulation only |
| Served asset identity | New **1/1**: entry HTML and JS/CSS hashes stable before/after; actual browser response hashes match at all widths | PASS |
| Extended browser total | `node scripts/readiness-browser.mjs`: **48 PASS / 0 FAIL / 48 total** | PASS |
| Boundaries | Latest `node scripts/readiness-boundaries.mjs`: **6/6**; scoped offline invoice, cross-user cached invoice/detail denial, visible desktop fields, unsaved-settings guard, exactly one winner and one 409 in parallel last-active archive | PASS |
| Offline unpaid retry | Latest `node scripts/readiness-offline.mjs`: online and genuinely offline reload, identical UUID on failed/retried requests, exactly one sale and zero payments | PASS |
| Offline paid retry | Latest `READINESS_PAID_RETRY=1 node scripts/readiness-offline.mjs`: pending advance survives offline reload; identical sale UUID, exactly one sale and one 5000-paisa payment | PASS |
| Free-plan CPU/account plan | Historical 31–47 ms CPU only; enforced plan unverified | OPEN / NOT TESTED in this rerun |
| Production recovery, actual UPI settlement, physical printing/devices, accountant approval | Require owner environment and sign-off | NOT TESTED |

### Integration checks for this checkout

The full unit suite and production build ran once. TypeScript integration errors were corrected and the affected web project rechecked. The existing Tailwind/Vite watchers regenerated the scoped print repair; the final browser checks verified those exact assets.

| Check | Actual result |
|---|---|
| TypeScript | `npm run typecheck`: Worker project passed; web integration errors corrected, then `./node_modules/.bin/tsc -p web/tsconfig.json --noEmit` **PASS** |
| `npm test` | **24 files / 203 tests PASS** |
| Focused checks after TypeScript corrections | `./node_modules/.bin/vitest run web/src/lib/form-schemas.test.ts web/src/lib/form-validation.test.ts web/src/lib/invoice-pdf.test.ts` — **3 files / 44 tests PASS** |
| `npm run build` | **PASS**, reported main `index-cEWyZin_.js`, CSS `index-B7_y-PxL.css`; later served assets are identified below |

### Actual latest served assets

The latest browser run records **2026-10-18T20:21:18.394Z–20:21:32.290Z** (**19 October, 01:51:18–01:51:32 IST**). Main HTML, JS, and CSS were fetched and SHA-256 checked before/after; actual browser response bytes matched at every viewport. The readiness output also records hashes and request times for lazy chunks.

| Asset | SHA-256 |
|---|---|
| `index-Cp04c0or.js` (566091 bytes) | `88573063be6f20cd651e6f4357f3e6310588a27c0e2e273133443aa5f9b9714b` |
| `index-t685cy6Y.css` (38291 bytes) | `570704aad53ae13d2a42deedbcbfba93362d07663ec4426a6f7263cdd09aac84` |
| `invoice-pdf-Ca0gq3ms.js` (includes embedded font) | `c5f54700019d656ce800b221fea0d75a143a6fcf9da392349c0dea65c4360db0` |
| `jspdf.es.min-DqxP1_n4.js` | `8ee1146175df3596158c97f2f8fd3aab8f90d3dd670854e58ae5314f6150cbee` |

A pre-existing `vite build --watch --config web/vite.config.mjs` process (PID **11940**, under `npm run dev` PID **11878**) and Tailwind watcher (PID **11939**) regenerated the scoped CSS change. The hashes above establish the bytes actually tested; earlier asset versions do not substitute for this rerun.

### Verified 5×7 print repair

- **Measured cause:** at the physical print-content width, the original two-item/Rx/advance layout was **747.4 px high**, exceeding the **626.6 px** budget. Resetting the screen's `100vh` minimum alone still produced two pages; 8 pt text alone was still **677.9 px**. Totals, balance/payment, Rx, and section spacing required compaction.
- **Focused correction:** only 5×7 rules inside `@media print` in `web/src/styles/input.css`: 115 mm maximum content width, zero screen/article minimum heights, 8 pt / 1.2 body, Inter headings, tighter padding/gaps, and visible overflow for longer bills. Existing `@page` 6 mm margins remain. This repair does not change A4/thermal rules or remove any invoice content.
- **Text extraction:** standard Inter numeric glyphs plus `font-feature-settings: "calt" 0` eliminate the alternate numeral/hyphen mappings that prevented exact PDF invoice-number extraction. Live experiments verified that disabling contextual alternates alone restored the hyphen without changing dimensions. Exact invoice number, amounts/₹, both item names, quantity/tax labels, payment, Rx columns, and footer now pass extraction assertions.
- **Final evidence:** all three screen widths produce one 5×7 page for the two-item/Rx/advance fixture; content **434.6×568.5 px**, all sections visible. A live probe with both advance and balance payments also fit at **588.3 px high**. No scaling, omitted sections, removed assertions, screenshots, or saved PDF evidence were used.

Native-share cancellation is **only an API simulation**. A real phone share sheet, user-activation behavior, recipient app, physical printer, and settlement remain NOT TESTED.

## Reproduce the local rerun

Use a **new** persistence directory for each full API run. Keep the temporary config beside an empty env file outside the repository. Its Worker entry, assets, and migration paths point to this checkout; use a distinct synthetic D1 identifier. Do not copy secrets or the existing development configuration into it. For final browser verification, finish the integration build first and record the served asset URLs/hashes and build provenance.

```sh
# T is the approved temporary-work directory; RUN is a new private directory below T.
# CFG="$RUN/wrangler.toml" is the isolated config; EMPTY_ENV="$RUN/empty.env" is empty.
export DBSTATE="$RUN/db-final"
export READINESS_FIXTURE="$RUN/fixture-final.json"
export READINESS_URL=http://127.0.0.1:8803
export READINESS_WRANGLER_CONFIG="$CFG"
export WRANGLER_SEND_METRICS=false
export WRANGLER_LOG_PATH="$RUN/wrangler.log"
export TMPDIR="$RUN"
# READINESS_SETUP_TOKEN is generated privately for this local run.
npx --no-install wrangler d1 migrations apply DB --local --config "$CFG" --persist-to "$DBSTATE"
npx --no-install wrangler d1 execute DB --local --config "$CFG" --persist-to "$DBSTATE" --file=scripts/seed.sql
npx --no-install wrangler dev --local --config "$CFG" --persist-to "$DBSTATE" --env-file "$EMPTY_ENV" --var "SETUP_TOKEN:$READINESS_SETUP_TOKEN" --port 8803 --inspector-port 9303 --ip 127.0.0.1

# In another terminal with the same environment; fixture/output must stay private:
READINESS_OUTPUT="$RUN/api-final.json" node scripts/readiness-api.mjs
# Lockout intentionally blocks this synthetic local IP. Reset ONLY the disposable DB:
npx --no-install wrangler d1 execute DB --local --config "$CFG" --persist-to "$DBSTATE" --command "DELETE FROM login_attempts"
node scripts/readiness-money.mjs
node scripts/readiness-security.mjs
READINESS_DB_PATH="$DBSTATE" node scripts/readiness-delete.mjs
# After the final integration build is complete and its asset identity is recorded:
npm install --prefix "$RUN/pdf-tools" --no-audit --no-fund --save-exact pdfjs-dist@5.4.296
export READINESS_PDFJS_MODULE="$RUN/pdf-tools/node_modules/pdfjs-dist/legacy/build/pdf.mjs"
READINESS_OUTPUT="$RUN/browser.json" READINESS_JSQR_MODULE="$RUN/qr-tools/node_modules/jsqr/dist/jsQR.js" node scripts/readiness-browser.mjs
READINESS_OUTPUT="$RUN/boundaries.json" node scripts/readiness-boundaries.mjs
node scripts/readiness-offline.mjs
READINESS_PAID_RETRY=1 node scripts/readiness-offline.mjs
```

The matrix is genuinely called by the API flow; running its module by itself performs no assertions. It covers 54 request scenarios × three callers, including logout. A 422 on an empty body proves that authorization reached validation; successful writes are covered separately. Browser checks require available Playwright Chromium. QR decoding uses temporary **jsqr@1.4.0**; without the decoder the script explicitly reports that assertion NOT TESTED. Print PDF buffers and downloaded PDF streams are parsed in memory with temporary **pdfjs-dist@5.4.296**, without screenshots or saved PDF evidence. Browser-managed temporary downloads are deleted; fixtures and raw logs stay private outside git.

## Open release condition and owner checks

1. **Free-plan login budget:** establish the actual Cloudflare plan, repeat valid/invalid logins under enforced limits, and measure realistic peak-day CPU/D1 usage. Do not weaken password hashing to obtain a pass. Historical staging resources were `optical-pos-readiness-20261014` (Worker/D1), not the client deployment; their present state and cleanup were not checked in this rerun.
2. **UPI and printing:** verify each real VPA/payee and receipt in merchant banking apps; test full/advance/balance amounts and physical A4/thermal bills. QR decoding and browser print-media content do not prove settlement or physical output.
3. **Devices/accounting:** validate installed PWA upgrades and shared-device offline workflows on actual hardware. Obtain accountant approval for tax rates/state split, inclusive/exclusive pricing, discounts, rounding, invoice numbering, historical invoices and refund/cancel wording. Current sale input has no HSN field.
4. **Access/handover:** create individual keeper accounts with intended assignments, configure/read back shop identity and invoice/payment settings, train retries against the original sale, and reconcile daily cash/UPI/refunds/dues. Record deployment and support/recovery ownership privately.
5. **Backup/recovery:** CSV exports are business extracts, **not a full database backup**. An authorized operator should export SQL privately, record release/migration state and counts, and restore into a separate **empty** recovery database first (do not apply schema migrations before importing a full dump). Compare relational counts/FKs, counters, invoice snapshots and money totals; revoke restored sessions and rehearse isolated access/billing before an approved cutover. No production-sized recovery or remote Time Travel restore was performed. Earlier D1 `PRAGMA integrity_check` was denied and is not a pass.

No production deployment or unconditional release/Free-plan approval is implied by this local evidence.
