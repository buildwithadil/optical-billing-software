# Local capacity study — 19 October 2026

## Verdict

This is a **directional local study**, not a Cloudflare Free-plan approval. It establishes that the current local SQLite/D1 workload becomes materially slower as one shop reaches 50,000 sales, while the sale-create path remains comparatively stable. The release decision remains **OPEN** until the owner measures the deployed Worker on the actual account and confirms the Free-plan CPU, D1 row quotas, and peak-day traffic.

**Latest storage evidence is the logo-assets rerun below.** The earlier tiny-logo storage conclusion is invalid for inline real images; [`LOGO_STORAGE.md`](LOGO_STORAGE.md) measures the original 40/150 KiB duplication and the asset fix. Historical timing tables are not remeasurements of the logo release.

## Measured local results

The harness ran against Wrangler's local D1 emulator with one shop, one customer, one item, one full cash payment, and one audit row per synthetic sale. Each endpoint was warmed once and then sampled five times. Times are end-to-end HTTP times from the local Node client and include the authenticated session refresh write.

| Synthetic sales | Synthetic + one measured API write | SQLite footprint incl. main/WAL/SHM | Sales list p50/p95 | Invoice search p50/p95 | Day report p50/p95 | Dues report p50/p95 | Customer history p50/p95 | Sale create |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 1,001 | 39.63 MB | 10.52 / 10.68 ms | 8.57 / 9.85 ms | 9.17 / 9.52 ms | 6.36 / 6.75 ms | 11.12 / 12.19 ms | 12.80 ms |
| 10,000 | 10,001 | 39.77 MB | 52.16 / 53.01 ms | 13.33 / 13.57 ms | 44.44 / 46.03 ms | 40.33 / 40.38 ms | 51.80 / 52.09 ms | 14.52 ms |
| 50,000 | 50,001 | 104.31 MB | 261.20 / 268.85 ms | 40.81 / 41.66 ms | 224.62 / 225.82 ms | 202.25 / 202.31 ms | 282.72 / 285.36 ms | 22.01 ms |

The footprint is deliberately conservative because it includes the SQLite main file, WAL, and shared-memory file. It is not the D1 `size_after` value. The 50,000-sale run is approximately 2.1 KB/sale including the synthetic related rows and local database overhead; extrapolation to the 5 GB D1 limit is only a rough storage signal, not a capacity guarantee.

## Observed bottlenecks

1. **Customer history** is the slowest read at 50,000 sales (p95 285.36 ms). A single customer was used intentionally to exercise the worst history fan-out; production customers will distribute this load, but a heavily shared family number can still create a large history.
2. **Day and dues reports** scan and aggregate growing sales/payment sets. They are already over 200 ms locally at 50,000 sales.
3. **Sales list** remains indexed for the shop/date path but grows to p95 268.85 ms in this local run. Cursor pagination limits the response size; it does not eliminate the cost of the report/history aggregates.
4. **Invoice search** scales more gently (p95 41.66 ms) because `idx_sales_invoice` is present.
5. **Sale creation** stayed below 25 ms locally, but local elapsed time is not Workers CPU time. The request performs authentication/session refresh, validation, several reads, an atomic D1 batch, and a read-back.

## Free-plan quota model

Cloudflare documentation reviewed for this audit lists Workers Free at **100,000 requests/day** and **10 ms CPU per invocation**, and D1 Free at **5,000,000 rows read/day**, **100,000 rows written/day**, and **5 GB**. These are account-level limits; the app's other requests consume the same budget.

The local emulator did **not** expose D1 `rows_read`, `rows_written`, or `size_after` metadata. `wrangler d1 execute --local --json` returned only query duration. Therefore this study does not claim an exact sale/day ceiling from D1 row quotas. The code path indicates that a paid sale writes at least a sale, one or more item rows, a payment row, and audit rows, plus invoice-counter/session updates. The safe planning model is therefore **well below 100,000 sales/day**, with the exact ceiling to be measured on the deployed plan rather than inferred from local SQLite.

At the HTTP quota alone, 100,000 sale-create requests/day is the absolute upper bound before any login, list, report, payment, retry, or static-worker request is counted. It is not a recommended operating target. Use the lower of the request, CPU, D1 read, D1 write, and storage budgets after measuring a representative peak day.

## Reproduce locally

The harness writes only to the supplied local Wrangler persistence directory and keeps its generated SQL/output outside the repository. Start an isolated local Worker with a disposable database, prepare a fixture with the existing readiness flow, and supply the actual local SQLite file path:

```sh
CAPACITY_WRANGLER_CONFIG="$RUN/wrangler.toml" \
CAPACITY_PERSIST_TO="$RUN/db" \
CAPACITY_URL="http://127.0.0.1:<port>" \
CAPACITY_FIXTURE="$RUN/fixture.json" \
CAPACITY_DB_SQLITE="$RUN/.../miniflare-D1DatabaseObject/<database>.sqlite" \
CAPACITY_OUTPUT="$RUN/capacity.json" \
node scripts/capacity-local.mjs
```

The default targets are `1000,10000,50000`; override them with `CAPACITY_TARGETS`. Do not point this harness at a remote database or at a production persistence directory.

The recorded run was generated at `2026-10-19T05:24:02.649Z` with five warmed samples per read workload. It used no screenshots, customer data, secrets, or committed database files.

## Owner-only follow-up

Before approving a production volume or Free-plan release, the owner must:

1. Confirm the actual Cloudflare account plan and deployed Worker/database IDs.
2. Run a representative peak-day load on an isolated deployment and record Worker CPU, invocation errors, D1 `rows_read`, `rows_written`, `size_after`, and request counts from Cloudflare's real response metadata/analytics.
3. Repeat with the largest realistic bill (multiple items, prescription, advance payment, logos, and retries), not only the one-line synthetic fixture.
4. Set alert thresholds below the hard quotas and record a per-day sales target that leaves room for authentication, reports, exports, and retries.
5. Re-run after any schema, index, password-iteration, report, or session-refresh change.

## Final performance-pass measurements

The previous synthetic study is retained above for comparison. The following run used a more representative **local** dataset: two shops, customers at about 40% of sales, 20 family customers with up to 20 sales each, two items per sale, prescriptions on 60% of sales, 1.4 payments per sale, two audit rows per sale, seven active brand logos, and a shop logo in the snapshot. For the quota comparison, the one-payment rows were full payments and the two-payment rows were advance plus balance, so the dataset had no outstanding dues; this exercises the partial index's empty/low-cardinality path.

### MEASURED: local HTTP p50/p95 (milliseconds)

| Sales | Home total | Home dues | Sales list | Day report | Customer history | Customer search | Invoice search | Login p50/p95 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 5.26 / 5.54 | 4.83 / 5.03 | 6.60 / 7.60 | 6.66 / 6.83 | 7.56 / 7.78 | 5.08 / 5.15 | 4.83 / 6.74 | 19.20 / 19.32 |
| 10,000 | 5.50 / 5.98 | 5.08 / 5.39 | 5.64 / 6.03 | 6.72 / 7.47 | 7.44 / 7.44 | 6.20 / 6.40 | 4.79 / 6.97 | 18.81 / 19.08 |
| 50,000 | 5.86 / 5.91 | 5.10 / 5.63 | 6.30 / 8.09 | 8.50 / 8.69 | 6.32 / 7.08 | 12.99 / 13.38 | 4.72 / 5.28 | 18.39 / 18.57 |

The core acceptance comparison passes in this workload: 50,000-sale p95 is below 2× the 1,000-sale p95 for Home total, Home dues, Sales list, and Day report. Name/phone/customer substring search remains a separate risk because `%term%` matching cannot use a selective B-tree range; the measured name-search p95 was 42.04 ms at 50,000 sales.

Sale writes were also measured locally:

| Operation | Elapsed time | Inserted row delta |
|---|---:|---|
| Sale, 1 item + full payment | 16.65–17.87 ms | 1 sale + 1 item + 1 payment + 2 audit rows |
| Sale, 3 items + full payment | 12.02–12.76 ms | 1 sale + 3 items + 1 payment + 2 audit rows |
| Sale, 8 items + full payment | 12.27–13.00 ms | 1 sale + 8 items + 1 payment + 2 audit rows |
| Balance payment | 9.73–11.00 ms | 1 payment + 1 audit row + cached-sale UPDATE |

Normal authenticated GETs wrote **0 session rows** in the run. The row deltas do not count the invoice-counter UPDATE; the session timestamp check separately confirmed no refresh on normal GETs.

### MEASURED: compacted local storage

After compacting copies of the same realistic dataset with SQLite `VACUUM INTO`, the database sizes were approximately 18.46 MB at 1,000 sales, 49.53 MB at 10,000 sales, and 187.82 MB at 50,000 sales. The incremental 10,000→50,000 slope is approximately **3,457 bytes per sale**, including related rows and indexes. These are SQLite estimates, not Cloudflare D1 `size_after` values.

### ESTIMATED: daily limit ceilings

The request budget has a simple upper bound of `100,000 requests/day ÷ 35 requests per sale session = 2,857 sales/day`. This is an absolute request-only ceiling and leaves no room for logins, reports, exports, retries, or other traffic; it is not an operating recommendation.

| Dataset size | Workers request ceiling | D1 rows-read ceiling | D1 rows-written ceiling |
|---:|---:|---|---|
| 1,000 | 2,857/day absolute | **Not measured**; use `5,000,000 ÷ measured rows-read per 35-request session` | Approximately **13,500/day** from 7.4 estimated writes per sale before login/retry overhead |
| 10,000 | 2,857/day absolute | **Not measured**; endpoint scans are bounded for the core paths, but customer substring search is not | Approximately **13,500/day** before overhead |
| 50,000 | 2,857/day absolute | **Not measured**; Cloudflare D1 metadata is required for an honest ceiling | Approximately **13,500/day** before overhead |

The 7.4 write estimate is `1 sale + 2 average items + 1.4 payments + 2 audit rows + 1 invoice-counter UPDATE`. It excludes login/session churn and retries. The local emulator exposed only query duration, not D1 `rows_read`, `rows_written`, or `size_after`; therefore no exact D1 rows-read sales/day claim is made.

### Customer-search rows-read model — MEASURED plan, ESTIMATED daily quota impact

Before 0008, one customer name/phone search examined approximately **20,000 customer rows** at the 50,000-sale/20,000-customer scale. Assuming one such search per bill, the customer-search portion alone was approximately **1,000,000 rows/day at 50 bills/day** and **3,000,000 rows/day at 150 bills/day**. This is a local plan-based estimate, not Cloudflare `meta.rows_read`.

After 0008, the same valid synthetic workload measured a `family` name prefix as a primary-key token range with **20 token rows and 20 customer joins**, and the `0123` last-four query as **2 token rows and 2 customer joins**. For a conservative 20-match name query, the customer-search portion models about **40 logical token/customer rows per search**: **2,000/day at 50 bills/day** and **6,000/day at 150 bills/day**, before the bounded sales result rows. If the bounded 26-row sales page is included, add at most about **1,300 / 3,900** result rows/day. These values are **ESTIMATED**, because D1 row accounting can differ from SQLite plan-node counts and depends on the actual query mix.

| Bills/day | Before 0008 customer-search rows/day | After 0008 token+customer rows/day, 20-match model | After 0008 + max 26 sales rows/search | Share of 5M D1 read quota, before / modeled after |
|---:|---:|---:|---:|---:|
| 50 | 1,000,000 | 2,000 | 3,300 | 20% / 0.066% |
| 150 | 3,000,000 | 6,000 | 9,900 | 60% / 0.198% |

The broadest prefixes can match many more tokens, and authentication, reports, picker retries, pagination, payments and other endpoints consume the same account quota. Use `DEBUG_D1_META=1` on a separate staging Worker and `scripts/measure-d1-search.mjs` with an explicit host allow-list to replace this model with real headers. No production D1 metadata was collected.

### ESTIMATED: years to the 5 GB storage limit

The previous 79.0/26.3/13.2/6.6-year table used a tiny inline logo and an incomplete synthetic fixture. **Do not use it to justify inline real logos.** The current projection uses the newly generated, relationally valid full datasets with 0008 search tokens and real shared images measured below: **5,385.0112 incremental bytes/sale**, with an 18 MB baseline floor.

| Sales/day | Estimated years, ~40 KiB shared shop logos | Estimated years, ~150 KiB shared shop logos |
|---:|---:|---:|
| 50 | 50.7 | 50.7 |
| 150 | 16.9 | 16.9 |
| 300 | 8.4 | 8.4 |
| 600 | 4.2 | 4.2 |

Formula: `(5,000,000,000 - 18,000,000) / (5,385.0112 × sales/day × 365)`. Both profiles have the same incremental slope: image growth is a fixed shared-asset cost, not a per-sale cost. The 18 MB baseline floor covers the small fixed difference in both profiles. These remain storage-only extrapolations; more items/Rx versions/payments/audits, longer text, new logo revisions, retained legacy inline invoices, churn/WAL/fragmentation and D1 accounting change the result. No request/read/write/CPU headroom is implied.

### MEASURED: reproducible logo-assets full-dataset rerun

`scripts/capacity-logo-storage.mjs` now builds its sources from tracked migrations 0001–0006 and `scripts/dev-only/seed.sql`, then applies 0007 and 0008 to **synthetic copies** and models NEW invoices with asset references and search tokens. It does not require an untracked database or change real/legacy invoices. Every scale has two equally used shops, customers at 40% of sales, 20 family customers with exactly 20 sales each, two items/sale, a distinct matching prescription on 60% of sales, 1.4 payments/sale, two audit rows/sale, seven distinct ~24 KiB brand images referenced per sale, and full shop/customer metadata. All invoices in this storage workload are fully paid.

| Sales | Customers | Rx rows | Items | Payments | Audit rows | Compacted bytes, ~40 KiB logos | Compacted bytes, ~150 KiB logos |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 400 | 600 | 2,000 | 1,400 | 2,000 | 6,033,408 | 6,328,320 |
| 10,000 | 4,000 | 6,000 | 20,000 | 14,000 | 20,000 | 54,349,824 | 54,644,736 |
| 50,000 | 20,000 | 30,000 | 100,000 | 70,000 | 100,000 | 269,750,272 | 270,045,184 |

Post-fix shop snapshots average **831 bytes** in this fuller fixture, regardless of image size. The two distinct real PNGs in each profile are 40,959/40,704 bytes or 153,600/153,344 bytes. Moving both shared images from ~40 to ~150 KiB costs **294,912 fixed allocated bytes** at every dataset size. 0008's token table adds the measured search-index storage; all schema/index/related-row costs are included. `VACUUM` leaves zero freelist pages and main-file length equals `page_count × page_size`. All sources and post-fix copies pass integrity/FK checks, payment-cache reconciliation, customer/Rx pairing, brand/asset references, item totals, gap-free counters, token backfill and expected distributions.

This rebuild also found **352 and 8,992 dangling FK references** in the historical 1k/10k synthetic inputs (none in the 50k input). Those earlier timing observations remain historical, not evidence from a relationally valid realistic workload. The new generator removes that dependency and creates clean fixtures from scratch. Its larger unique-Rx/full-metadata workload plus customer-search tokens explains why the current projection is more conservative than the previous ~3,457-byte slope; the difference is not logo duplication returning.

Reproduce with Node 26, an existing private directory outside the repository, and no server/account/credentials:

```sh
CAPACITY_SYNTHETIC_ONLY=1 CAPACITY_COPY_DIR="$RUN" \
node scripts/capacity-logo-storage.mjs > "$RUN/capacity-logo.json"
```

Generated databases use exclusive unique filenames and stay outside git. Optional `--copy-from-sources <1k.sqlite> <10k.sqlite> <50k.sqlite>` uses read-only synthetic originals and normalizes only the copies. Default from-scratch mode is the recorded projection above. No remote D1 operation or new application dependency is involved.

### Daily quota failure behavior

Cloudflare's daily reset is **00:00 UTC (05:30 IST)**, not local midnight. When a Workers request or D1 quota is exhausted, the API may return a Cloudflare/platform error or a failed request before the application JSON handler runs. The current client shows its generic global error feedback (`Something went wrong. Try again.`) for server failures and the network retry feedback for a network failure; it cannot distinguish every platform quota error. Operators should stop retry loops, preserve the offline draft where applicable, record the time, and retry after the reset or an owner-approved capacity change.

### Query plans and ESTIMATED scan counts

Plans were collected with SQLite `EXPLAIN QUERY PLAN` against the 50,000-sale local copy. Representative `sqlite3 .stats on` checks were also run; exact D1 rows-read values remain unavailable.

| Endpoint/query | Plan evidence | ESTIMATED rows examined |
|---|---|---:|
| Home total | `SEARCH sales USING INDEX idx_sales_shop_created_id (shop_id=? AND created_at>? AND created_at<?)` | 76 sales in the selected shop/day range |
| Home dues | `SEARCH sales USING INDEX idx_sales_active_due (shop_id=?)` | 0 in the all-paid benchmark; equals active unpaid rows when dues exist |
| Sales list | bounded subquery uses `idx_sales_shop_created_id`, then scans the materialized result | ≤26 sales rows before joins |
| Invoice digits | `SEARCH sales USING INDEX idx_sales_shop_seq (shop_id=? AND seq=?)` | 1 sequence match per shop/year in the fixture |
| Day sales | `SEARCH sales USING INDEX idx_sales_shop_date (shop_id=? AND created_at>? AND created_at<?)` | 76 sales in the selected shop/day range |
| Day payments | `SEARCH payments USING INDEX idx_payments_date`, then sale primary-key lookup | 146 payment rows on the selected day |
| Day due | `SEARCH sales USING INDEX idx_sales_active_due (shop_id=? AND created_at<?)` | 0 in the all-paid benchmark |
| Customer history | `SEARCH sales USING INDEX idx_sales_customer (customer_id=?)`, `LIMIT 26` | 20 family sales + header aggregate over that customer's indexed history |
| Customer search | `SCAN customers USING INDEX idx_customers_created` for `%term%` | 20,000 customer rows at this size |
| Session lookup | primary-key search on `sessions.token_hash`, user primary-key lookup | 1 session + 1 user |

There is no base-table `SCAN` of `sales`, `payments`, or `audit_log` in the core hot plans. The `SCAN s` shown for Sales list is the bounded 26-row derived result, not a scan of the sales table. Customer substring search is the documented remaining scan risk.
