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
