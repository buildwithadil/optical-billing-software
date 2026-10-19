# Shop-logo storage evidence

## Item 1 — before the fix (19 October 2026)

**The earlier 114-byte placeholder measurement was not representative. Real logos duplicate tens or hundreds of kilobytes into every invoice.** This run generated actual 300×300 RGB PNGs (deterministic texture and optical blue circles, valid IHDR/IDAT/IEND, no filler chunks), saved each on a disposable local shop, and created sales through the Worker API at `v1.4.1-perf`.

| PNG image bytes | Base64 data URL bytes | `shop_snapshot` bytes | Whole sales-row value bytes | Extra DB bytes per 1,000 sales |
|---:|---:|---:|---:|---:|
| 40,959 (~40 KiB) | 54,634 | 55,124 | 55,525 | 56,320,000 (~53.71 MiB) |
| 153,600 (150 KiB) | 204,822 | 205,312 | 205,713 | 205,156,352 (~195.65 MiB) |

MEASURED row bytes are the sum of UTF-8 stored values (not JSON response size; excludes SQLite record/index overhead). Extra DB size is the difference in SQLite `page_count × page_size` between two isolated 1,000-sale tables with identical indexes and contents except the logo. Related items/payments/audits are excluded from that difference.

The old server accepts the 40 KiB PNG but rejects the 150 KiB PNG with 422 because it limits the **data URL length** to 150 KiB, not decoded image bytes. For the second stored-record measurement only, the valid PNG was assigned to the shop through local SQLite; sale creation still used the unchanged Worker API. No remote database was used.

Reproduce against a disposable pre-0007 local DB/Worker with Node 26:

```sh
LOGO_URL=http://127.0.0.1:<port> \
LOGO_DB_PATH="$RUN/db/.../<database>.sqlite" \
LOGO_USERNAME=<synthetic-admin> LOGO_PASSWORD=<private-test-password> \
node scripts/measure-logo-snapshot.mjs
```

The harness generates images in memory and prints numeric evidence only. No PNG, screenshot, database, or credentials are committed.
