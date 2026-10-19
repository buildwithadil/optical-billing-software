# Local capacity study — 19 October 2026

## Verdict

This is a **directional local study**, not a Cloudflare Free-plan approval. It establishes that the current local SQLite/D1 workload becomes materially slower as one shop reaches 50,000 sales, while the sale-create path remains comparatively stable. The release decision remains **OPEN** until the owner measures the deployed Worker on the actual account and confirms the Free-plan CPU, D1 row quotas, and peak-day traffic.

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
