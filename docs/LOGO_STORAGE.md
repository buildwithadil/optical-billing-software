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

## Items 2–4 — after immutable assets

`0007_logo_assets.sql` backfills current shop images once, clears the legacy shop image column, and prevents asset updates/deletes. It does **not** rewrite old sale snapshots. New uploads use WebCrypto SHA-256; migrated assets retain a NULL hash and exact-byte fallback deduplication. Each new snapshot stores only the selected asset ID; detail resolves `shop_logo_data_url` separately. Old embedded-image payloads remain supported, including caches created before the resolved field existed.

### MEASURED: real images through the post-fix API

| PNG image bytes | Data URL bytes (shared once) | New `shop_snapshot` bytes | Sales-row value bytes | Extra allocated DB bytes / 1,000 sales versus reference-free control |
|---:|---:|---:|---:|---:|
| 40,959 | 54,634 | 531 | 932 | 0 |
| 153,600 | 204,822 | 531 | 932 | 0 |

These fresh-DB rows use 36-character asset UUIDs, full minimal-sale metadata, and the same row-value definition as item 1. The upgraded DB's 32-character migration IDs produced 522-byte snapshots / 923-byte rows (small metadata differences also apply). Neither snapshot has a `logo_data_url` property. Both real images are accepted through the API; 153,603-byte and 154,622-byte PNGs return 422 without changing the shop/asset count.

Each 1,000-sale isolated DB measured **1,822,720 bytes**, both with and without the reference, including every sales index. **Zero extra allocated pages is not zero reference cost:** the UUID property adds **55 value bytes/sale** (51 for migrated IDs), which fit existing page slack in this fixture. The former **56,320,000 / 205,156,352 bytes per 1,000 sales** image duplication is gone. Related items/payments/audits are excluded from this isolated comparison.

Assets still cost storage: independent single-asset DBs measured 69,632 and 221,184 bytes including their schema/root pages. A combined two-asset DB measured **274,432 bytes**, versus 16,384 empty: **258,048 incremental bytes once**, not per 1,000 invoices. Single-asset figures are not additive. Reuploads reuse assets; every distinct future logo revision remains retained. Legacy sale snapshots keep their existing image cost.

```sh
LOGO_URL=http://127.0.0.1:<port> LOGO_DB_PATH="$RUN/db/.../<database>.sqlite" \
LOGO_USERNAME=<synthetic-admin> LOGO_PASSWORD=<private-test-password> \
node scripts/measure-logo-assets.mjs
```

This runs 31 assertion groups: valid PNG CRC/raster, exact decoded boundary, deduplication, reference-only snapshots, resolved bytes, unchanged complete invoices after replace/clear/reupload, 10 populated list/search/history/report probes without snapshots/images, and UPDATE/DELETE trigger rejection. Fixtures stay in the supplied disposable database; 1,000-row clones stay in memory. Live `dbstat` and isolated-table measurements are labeled separately; neither is Cloudflare D1 `size_after`.
