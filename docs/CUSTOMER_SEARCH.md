# Customer-search performance evidence

## Baseline — before `0008_customer_search.sql`

The recorded baseline uses the disposable **50,008-sale / 20,000-customer** local SQLite fixture from the previous capacity run. It is not a remote D1 measurement.

```sh
CUSTOMER_SEARCH_DB="$RUN/vacuum-50000.sqlite" node scripts/measure-customer-search.mjs
```

Observed SQLite plans:

| Surface/query | EXPLAIN plan | Approximate rows examined |
|---|---|---:|
| Customers page / picker name + phone | `SCAN customers USING INDEX idx_customers_created` | **20,000 customers** |
| Sales-page customer prelookup, name | `SCAN customers` | **20,000 customers** |
| Sales-page customer prelookup, phone | `SCAN customers` | **20,000 customers** |
| Sales-page sale lookup after IDs | `SEARCH s USING INDEX idx_sales_shop_created_id (shop_id=?)` | **~25,004 sales** in one shop, before customer filtering |

The old predicates were `name LIKE '%term%'` and `phone LIKE '%term%'`. The leading wildcard prevents a selective B-tree range scan; `LIMIT 20/26/5000` limits returned rows, not rows examined. The sales page therefore paid the customer-table scan first, then scanned the selected shop's sales index range.

The script emits the complete `EXPLAIN QUERY PLAN` output and records this distinction between approximate local rows and authoritative Cloudflare `meta.rows_read`. The latter is only available through the optional staging-only debug header described in the README.

## Acceptance for the indexed implementation

After 0008, name/phone customer lookup plans must contain no `SCAN customers`; token plans must use the `(token, customer_id)` primary key range. Approximate rows examined should be close to matching token rows plus returned customer/sale rows, rather than 20,000 customers. Sales still uses `idx_sales_customer` after token matches, and Home remains name+invoice only while Sales remains name+phone+invoice.

## Measured after 0008 — 50,000 sales / 20,000 customers

The same script ran against a compacted, full synthetic 50,000-sale database generated from tracked migrations. The `family` name prefix matched 20 token rows and 20 customers; the `0123` last-four range matched 2 token rows and 2 customers. Plans reported `SEARCH customer_search_tokens USING INDEX sqlite_autoindex_customer_search_tokens_1 (token>? AND token<?)` and primary-key customer joins. The sales customer lookup reported `SEARCH s USING INDEX idx_sales_customer`; no customer-table scan appeared. The generated `family` fixture yielded approximately 200 matching sales in the selected shop before the result limit.

| Surface | Before 0008 | After 0008 | Classification |
|---|---:|---:|---|
| Customer name/picker prelookup | ~20,000 customer rows | 20 token rows + 20 customer joins for `family` | **MEASURED local SQLite plan/approximation** |
| Customer phone last-four prelookup | ~20,000 customer rows | 2 token rows + 2 customer joins for `0123` | **MEASURED local SQLite plan/approximation** |
| Sales customer prelookup | ~20,000 customer rows | Same token range, then `idx_sales_customer` | **MEASURED local SQLite plan/approximation** |
| One 150-bill day, customer-search rows read | 3,000,000 customer rows at 20,000/search | ~3,000 matching token/customer rows for a 20-match name query, plus bounded sales rows | **ESTIMATED workload model; not D1 metadata** |
| One 150-bill day, worst-case broad name prefix | 3,000,000 customer rows at 20,000/search | Depends on matching token range; measure actual `meta.rows_read` | **ESTIMATED / account measurement required** |

The 150-bill estimate assumes one name/phone customer search per bill and the measured 20-match example: roughly 20 token rows + 20 customer joins per search, or about 6,000 token/customer rows/day; the table's compact 3,000,000 “before” value is the old 20,000-row scan × 150. It deliberately does **not** claim that D1 counts each SQLite plan row one-for-one. Use the staging Worker debug headers to replace this model with real `meta.rows_read`/`rows_written` values. Invoice-only searches still use the existing sequence index and do not invoke customer tokens.
