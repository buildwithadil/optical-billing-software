# Capacity and performance — current evidence

## Current verdict

**Local evidence passes the recorded performance targets; production capacity is
still OPEN.** The measurements below are disposable local Wrangler/D1 results,
not Cloudflare Free-plan approval. The owner must measure the deployed Worker and
account quotas before promising a sales/day ceiling.

The final local release runner also completed the fresh and upgraded functional
gates after the billed-by and settings changes. That evidence validates behavior
and data preservation, not Cloudflare CPU, rows-read, rows-written, storage, or
quota headroom.

## Latest recorded workload

The latest reproducible run used Node 26.0.0, Wrangler 4.149.0, two shops,
customers at about 40% of sales, 20 family customers with up to 20 sales each,
two items per sale, prescriptions on 60% of sales, 1.4 payments per sale, two
audit rows per sale, seven active brand logos, shop-logo snapshots, 0008 search tokens,

| Sales | Home | Home dues | Sales list | Day report | Customer history | Customer search | Invoice search |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 5.26/5.54 | 4.83/5.03 | 6.60/7.60 | 6.66/6.83 | 7.56/7.78 | 5.08/5.15 | 4.83/6.74 |
| 10,000 | 5.50/5.98 | 5.08/5.39 | 5.64/6.03 | 6.72/7.47 | 7.44/7.44 | 6.20/6.40 | 4.79/6.97 |
| 50,000 | 5.86/5.91 | 5.10/5.63 | 6.30/8.09 | 8.50/8.69 | 6.32/7.08 | 12.99/13.38 | 4.72/5.28 |

The 50,000-sale p95 stayed below twice the 1,000-sale p95 for the core Home,
dues, sales-list, and day-report paths. Customer substring search remains the
known risk: the measured broad name search was about 42 ms p95 at 50,000 sales.

Sale writes were 12–18 ms locally for one, three, or eight items; a balance
payment was 9.73–11.00 ms. These are elapsed client timings, not Workers CPU.

## Storage and quota model

Compacted local copies of the realistic dataset were about 18.46 MB at 1,000
sales, 49.53 MB at 10,000, and 187.82 MB at 50,000. The 10,000-to-50,000 slope
was about 3,457 bytes/sale for that fixture. The logo-asset full-dataset rerun,
which includes richer relational data and search tokens, measured 5,385.0112
incremental bytes/sale with an 18 MB baseline floor. These are SQLite estimates,
not D1 `size_after` values.

The recorded Cloudflare documentation model was Workers Free 100,000
requests/day, 10 ms CPU/invocation, D1 Free 5,000,000 rows read/day,
100,000 rows written/day, and 5 GB. The local emulator did not expose D1
`rows_read`, `rows_written`, or `size_after`, so no exact quota ceiling is
claimed. A conservative request-only model of 35 requests per sale session is
2,857 sales/day before logins, reports, retries, exports, or other traffic; this
is an absolute bound, not an operating target.

Customer search improved from an estimated scan of about 20,000 customer rows
per broad query before migration 0008 to about 20 token rows and 20 customer
joins for the measured 20-match name query, or two token rows/two joins for a
last-four query. D1 accounting still needs a deployed metadata run.

## Reproduce safely

Use a new private directory outside the repository and never point the harness
at production or a remote database:

```sh
CAPACITY_SYNTHETIC_ONLY=1 CAPACITY_COPY_DIR="$RUN" \
  node scripts/capacity-logo-storage.mjs > "$RUN/capacity-logo.json"

CAPACITY_WRANGLER_CONFIG="$RUN/wrangler.toml" \
CAPACITY_PERSIST_TO="$RUN/db" \
CAPACITY_URL="http://127.0.0.1:<port>" \
CAPACITY_FIXTURE="$RUN/fixture.json" \
CAPACITY_DB_SQLITE="$RUN/.../<database>.sqlite" \
CAPACITY_OUTPUT="$RUN/capacity.json" \
  node scripts/capacity-local.mjs
```

The default targets are 1,000, 10,000, and 50,000; set `CAPACITY_TARGETS` to
change them. Keep generated databases, logs, fixtures, and SQL outside git.

Use `make release-local` for the disposable fresh/upgraded API, browser, offline,
money, search, security, concurrency, catalog/logo, and invoice gates. Use the
capacity commands above for workload measurements; do not infer a production
sales/day limit from the functional pass.

## Owner sign-off required

Before production approval, record the account plan, Worker/database IDs, peak
request/CPU/D1/storage headroom, a representative multi-item/Rx/payment/logo
load, alert thresholds, and an isolated backup/restore rehearsal. Re-run after
schema, index, password-iteration, report, or session changes. Quota exhaustion
may happen before application JSON handling; stop retry loops, preserve offline
drafts, record the time, and follow the owner runbook.

Historical timing, storage, query-plan, quota, and reproducibility tables moved
to [`audit-history/CAPACITY-2026-10-19.md`](audit-history/CAPACITY-2026-10-19.md).
