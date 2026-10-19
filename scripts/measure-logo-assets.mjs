// LOCAL ONLY: disposable post-0007 Worker + SQLite. Node 26; no dependencies/files written.
// LOGO_URL=http://127.0.0.1:<port> LOGO_DB_PATH=<local.sqlite> \
// LOGO_USERNAME=<synthetic-admin> LOGO_PASSWORD=<private-password> node scripts/measure-logo-assets.mjs
import { DatabaseSync } from "node:sqlite";
import { realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import { pngNear } from "./measure-logo-snapshot.mjs";

class MeasurementError extends Error {}
const results = { ok: false, assertionsPassed: [], images: [], listRoutes: [] };
let stage = "configuration", db, cookie = "", base, databasePath;
function check(condition, label) {
  if (!condition) throw new MeasurementError(label);
}
function passed(label) { results.assertionsPassed.push(label); }
const bytes = (value) => value == null ? 0 : Buffer.byteLength(String(value));
const rowBytes = (row) => Object.values(row).reduce((sum, value) => sum + bytes(value), 0);
const quote = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const asDataUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;

async function request(method, endpoint, body) {
  // Never follow a redirect off loopback or print a response, request, or native error.
  const response = await fetch(`${base}/api${endpoint}`, {
    method, redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const nextCookie = response.headers.get("set-cookie");
  if (nextCookie) cookie = nextCookie.split(";")[0];
  const text = await response.text();
  let payload;
  try { payload = JSON.parse(text); } catch { throw new MeasurementError("API returned non-JSON"); }
  return { status: response.status, body: payload, jsonBytes: Buffer.byteLength(text) };
}

async function expect(method, endpoint, body, status) {
  const response = await request(method, endpoint, body);
  check(response.status === status, `Unexpected API status: expected ${status}, received ${response.status}`);
  return response;
}

function crc32(input) {
  let value = 0xffffffff;
  for (const byte of input) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function validatePng(png) {
  check(png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")), "PNG signature");
  const chunks = [], compressed = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset), end = offset + 12 + length;
    check(end <= png.length, "PNG chunk bounds");
    const kind = png.toString("ascii", offset + 4, offset + 8);
    check(crc32(png.subarray(offset + 4, end - 4)) === png.readUInt32BE(end - 4), "PNG CRC");
    if (kind === "IHDR") {
      check(length === 13 && png.readUInt32BE(offset + 8) === 300 && png.readUInt32BE(offset + 12) === 300, "PNG is 300 by 300");
      check(png[offset + 16] === 8 && png[offset + 17] === 2, "PNG is 8-bit RGB");
    }
    if (kind === "IDAT") compressed.push(png.subarray(offset + 8, end - 4));
    chunks.push(kind);
    offset = end;
  }
  check(chunks.join(",") === "IHDR,IDAT,IEND", "PNG has real image chunks only, no padding");
  const raster = inflateSync(Buffer.concat(compressed));
  check(raster.length === 300 * 901, "PNG raster decodes completely");
  for (let y = 0; y < 300; y++) check(raster[y * 901] === 0, "PNG scanline filter");
}

function schemaFor(table) {
  return {
    sql: db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table).sql,
    columns: db.prepare(`PRAGMA table_info(${quote(table)})`).all().map((row) => row.name),
    indexes: db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND tbl_name = ? ORDER BY name").all(table)
  };
}

function allocation(connection, table) {
  const objects = connection.prepare(
    `SELECT d.name, s.type, COUNT(*) AS pages, SUM(d.pgsize) AS allocatedBytes,
            SUM(d.payload) AS payloadBytes, SUM(d.unused) AS unusedBytes
     FROM dbstat AS d INNER JOIN sqlite_schema AS s ON s.name = d.name
     WHERE s.tbl_name = ? AND s.type IN ('table', 'index')
     GROUP BY d.name, s.type ORDER BY d.name`
  ).all(table);
  check(objects.some((row) => row.type === "table"), "dbstat table allocation is available");
  return { objects, allocatedBytes: objects.reduce((sum, row) => sum + row.allocatedBytes, 0) };
}

function pages(connection) {
  const pageSize = connection.prepare("PRAGMA page_size").get().page_size;
  const pageCount = connection.prepare("PRAGMA page_count").get().page_count;
  const freelistPages = connection.prepare("PRAGMA freelist_count").get().freelist_count;
  return { pageSize, pageCount, allocatedBytes: pageCount * pageSize, freelistPages,
    freelistBytes: freelistPages * pageSize, nonFreelistBytes: (pageCount - freelistPages) * pageSize };
}

function liveStorage() {
  db.exec("BEGIN");
  try {
    const assets = db.prepare(
      `SELECT COUNT(*) AS rows, COALESCE(SUM(length(CAST(data_url AS BLOB))), 0) AS dataUrlValueBytes,
              COALESCE(SUM(length(CAST(id AS BLOB)) + COALESCE(length(CAST(sha256 AS BLOB)), 0)
                + length(CAST(data_url AS BLOB)) + length(CAST(created_at AS BLOB))), 0) AS rowValueBytes
       FROM shop_logo_assets`
    ).get();
    const counts = {};
    for (const table of ["shops", "customers", "sales", "sale_items", "payments", "audit_log"]) {
      counts[table] = db.prepare(`SELECT COUNT(*) AS count FROM ${quote(table)}`).get().count;
    }
    return { wholeDatabase: pages(db), rowCounts: counts, sharedAssets: { ...assets, ...allocation(db, "shop_logo_assets") } };
  } finally { db.exec("COMMIT"); }
}

function isolatedTable(table, rows) {
  const schema = schemaFor(table), memory = new DatabaseSync(":memory:");
  try {
    memory.exec(`PRAGMA page_size = ${results.sqlite.pageSize}; PRAGMA foreign_keys = OFF`);
    memory.exec(schema.sql);
    for (const index of schema.indexes) if (index.sql) memory.exec(index.sql);
    const schemaOnlyDbBytes = pages(memory).allocatedBytes;
    const insert = memory.prepare(`INSERT INTO ${quote(table)} (${schema.columns.map(quote).join(",")}) VALUES (${schema.columns.map(() => "?").join(",")})`);
    memory.exec("BEGIN");
    for (const row of rows) insert.run(...schema.columns.map((column) => row[column]));
    memory.exec("COMMIT");
    const populated = pages(memory);
    check(memory.prepare(`SELECT COUNT(*) AS count FROM ${quote(table)}`).get().count === rows.length, "Isolated clone row count");
    check(isDeepStrictEqual(memory.prepare(`PRAGMA index_list(${quote(table)})`).all().map((row) => row.name).sort(), schema.indexes.map((row) => row.name).sort()), "All existing indexes retained in isolated clone");
    return { rows: rows.length, schemaOnlyDbBytes, populatedDbBytes: populated.allocatedBytes,
      incrementalDbBytes: populated.allocatedBytes - schemaOnlyDbBytes,
      tableAndIndexes: allocation(memory, table) };
  } finally { memory.close(); }
}

function thousandSales(sale, withoutReference) {
  const snapshot = JSON.parse(sale.shop_snapshot);
  if (withoutReference) delete snapshot.logo_asset_id;
  check(!Object.hasOwn(snapshot, "logo_data_url"), "Clone snapshot has no inline image property");
  const rows = Array.from({ length: 1000 }, (_, index) => ({
    ...sale, id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    seq: index + 1, invoice_no: `LSP/${sale.fy}/${String(index + 1).padStart(4, "0")}`,
    shop_snapshot: JSON.stringify(snapshot)
  }));
  return isolatedTable("sales", rows);
}

function assetCount() { return db.prepare("SELECT COUNT(*) AS count FROM shop_logo_assets").get().count; }

function checkSnapshot(snapshot, assetId) {
  check(snapshot.logo_asset_id === assetId, "Sale snapshot keeps its original logo_asset_id");
  check(!Object.hasOwn(snapshot, "logo_data_url"), "New snapshot omits inline logo_data_url entirely");
  check(!JSON.stringify(snapshot).includes("data:image/"), "New snapshot contains no image bytes");
}

async function unchanged(invoices) {
  for (const invoice of invoices) {
    const stored = db.prepare("SELECT shop_snapshot FROM sales WHERE id = ?").get(invoice.sale.id);
    check(stored.shop_snapshot === invoice.sale.shop_snapshot, "Stored invoice snapshot unchanged after live shop edits");
    const detail = await expect("GET", `/sales/${invoice.sale.id}`, undefined, 200);
    check(isDeepStrictEqual(detail.body, invoice.detail), "Complete old invoice response unchanged after live shop edits");
  }
}

function noImagesOrSnapshots(value) {
  if (typeof value === "string") {
    check(!/data:image\//iu.test(value) && !value.includes('"logo_asset_id"'), "List contains no serialized image or snapshot");
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      check(!/snapshot/iu.test(key), "List omits snapshot properties");
      if (/data_?url/iu.test(key)) check(child == null, "List contains no image data URL value");
      noImagesOrSnapshots(child);
    }
  }
}

async function lists(shop, customer, invoices) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const probes = [
    ["shops", "/shops", (body) => body.shops?.some((row) => row.id === shop.id)],
    ["sales", `/sales?shop=${shop.id}&limit=100`, (body) => invoices.every((invoice) => body.sales?.some((row) => row.id === invoice.sale.id))],
    ["sales-name-search", `/sales?shop=${shop.id}&q=Logo%20Probe&limit=100`, (body) => body.sales?.length === invoices.length],
    ["sales-invoice-search", `/sales?shop=${shop.id}&match=name_invoice&q=LSP%2F&limit=100`, (body) => body.sales?.length === invoices.length],
    ["sales-phone-search", `/sales?shop=${shop.id}&q=9000000078&limit=100`, (body) => body.sales?.length === invoices.length],
    ["customers", "/customers?q=Logo%20Probe&limit=100", (body) => body.customers?.some((row) => row.id === customer.id)],
    ["customer-history", `/customers/${customer.id}`, (body) => body.sales?.length === invoices.length],
    ["report-dues", `/reports/dues?shop=${shop.id}`, (body) => body.dues?.some((row) => row.customer_id === customer.id)],
    ["report-day", `/reports/day?shop=${shop.id}&date=${today}`, (body) => body.totals?.sale_count === invoices.length],
    ["report-today", `/reports/today?shop=${shop.id}`, (body) => body.total_paise === invoices.length * 10000]
  ];
  for (const [name, endpoint, containsFixture] of probes) {
    const response = await expect("GET", endpoint, undefined, 200);
    check(containsFixture(response.body), "List probe includes fixture data");
    noImagesOrSnapshots(response.body);
    results.listRoutes.push({ name, status: response.status, jsonBytes: response.jsonBytes, noSnapshotsOrImageBytes: true });
    passed(`${name}: nonempty fixture response has no snapshots/image bytes`);
  }
}

function immutableAsset(asset) {
  // Only deliberate live-SQL writes: trigger probes, always inside rolled-back transactions.
  const writer = new DatabaseSync(databasePath);
  try {
    writer.exec("PRAGMA busy_timeout = 5000");
    const probes = [
      ["update", "UPDATE shop_logo_assets SET data_url = data_url WHERE id = ?"],
      ["delete", "DELETE FROM shop_logo_assets WHERE id = ?"]
    ];
    for (const [name, sql] of probes) {
      let blocked = false;
      writer.exec("BEGIN IMMEDIATE");
      try { writer.prepare(sql).run(asset.id); }
      catch (error) { blocked = error.message === "SHOP_LOGO_ASSET_IMMUTABLE"; }
      finally { writer.exec("ROLLBACK"); }
      check(blocked, `Append-only asset ${name} trigger rejects the write`);
      passed(`append-only asset ${name} blocked by SHOP_LOGO_ASSET_IMMUTABLE (rolled back)`);
    }
    check(isDeepStrictEqual(db.prepare("SELECT * FROM shop_logo_assets WHERE id = ?").get(asset.id), asset), "Trigger probes leave original asset intact");
  } finally { writer.close(); }
}

async function main() {
  for (const name of ["LOGO_URL", "LOGO_DB_PATH", "LOGO_USERNAME", "LOGO_PASSWORD"]) check(Boolean(process.env[name]), `${name} is required`);
  const url = new URL(process.env.LOGO_URL);
  check(["http:", "https:"].includes(url.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "LOGO_URL must use a loopback host");
  check(!url.username && !url.password && url.pathname === "/" && !url.search && !url.hash, "LOGO_URL must be a bare local origin");
  check(isAbsolute(process.env.LOGO_DB_PATH) && !process.env.LOGO_DB_PATH.startsWith("//"), "LOGO_DB_PATH must be an absolute local file path");
  databasePath = realpathSync(process.env.LOGO_DB_PATH);
  check(statSync(databasePath).isFile(), "LOGO_DB_PATH must be an existing SQLite file");
  base = url.origin;
  db = new DatabaseSync(databasePath, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000");
  check(db.prepare("PRAGMA table_info(shops)").all().some((row) => row.name === "logo_asset_id"), "Migration 0007 must already be applied");
  check(db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = 'shop_logo_assets'").get().count >= 2, "Asset append-only triggers exist");
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  results.source = { revision: git("rev-parse", "HEAD"), branch: git("branch", "--show-current"), workingTreeDirty: Boolean(git("status", "--porcelain")) };
  results.runtime = { node: process.version, sqlite: db.prepare("SELECT sqlite_version() AS version").get().version, platform: process.platform, arch: process.arch };
  results.sqlite = { pageSize: pages(db).pageSize, salesColumns: schemaFor("sales").columns.length,
    salesIndexes: schemaFor("sales").indexes.map((row) => row.name) };
  passed("loopback origin, existing local SQLite, post-0007 schema; redirects disabled");
  stage = "authenticate";
  await expect("POST", "/auth/login", { username: process.env.LOGO_USERNAME, password: process.env.LOGO_PASSWORD }, 200);
  check(Boolean(cookie), "Local authentication returned a session cookie");
  passed("local API authentication");
  results.liveBefore = liveStorage();

  stage = "create-disposable-fixtures";
  const shop = (await expect("POST", "/shops", { name: "Logo Storage Probe", invoice_prefix: "LSP", invoice_format: "{PREFIX}/{FY}/{SEQ4}" }, 201)).body;
  const customer = (await expect("POST", "/customers", { name: "Logo Probe Customer", phone: "9000000078" }, 201)).body;
  check(Boolean(db.prepare("SELECT id FROM shops WHERE id = ?").get(shop.id)) && Boolean(db.prepare("SELECT id FROM customers WHERE id = ?").get(customer.id)), "API and LOGO_DB_PATH refer to the same local database");
  passed("disposable shop/customer created through API and found in supplied SQLite");

  const invoices = [], fixtureAssets = new Map();
  for (const kib of [40, 150]) {
    stage = `upload-and-measure-${kib}KiB`;
    const png = pngNear(kib * 1024), dataUrl = asDataUrl(png);
    validatePng(png);
    check(png.length === (kib === 40 ? 40959 : 153600), "Baseline generator output sizes preserved, including exact 150 KiB");
    passed(`${kib}KiB input: real 300px RGB PNG, CRC/raster verified, no filler chunks`);
    const beforeUpload = assetCount();
    const upload = await expect("PATCH", "/shops", { id: shop.id, logo_data_url: dataUrl }, 200);
    const assetId = upload.body.logo_asset_id;
    check(typeof assetId === "string" && assetId.length > 0, "API upload returns asset reference");
    check(upload.body.logo_data_url === dataUrl, "Shop API resolves uploaded image exactly");
    const asset = db.prepare("SELECT * FROM shop_logo_assets WHERE id = ?").get(assetId);
    check(asset?.data_url === dataUrl, "API stored original image in shared assets");
    check(asset.sha256 == null || asset.sha256 === createHash("sha256").update(dataUrl).digest("hex"), "Asset hash matches upload, or is a migrated NULL hash");
    const storedShop = db.prepare("SELECT logo_asset_id, logo_data_url FROM shops WHERE id = ?").get(shop.id);
    check(storedShop.logo_asset_id === assetId && storedShop.logo_data_url === null, "Shop stores reference without duplicate image");
    const afterUpload = assetCount();
    check(afterUpload === beforeUpload || afterUpload === beforeUpload + 1, "Upload adds at most one shared asset");
    check(db.prepare("SELECT COUNT(*) AS count FROM shop_logo_assets WHERE data_url = ?").get(dataUrl).count === 1, "Exactly one shared row stores this image");
    const duplicate = await expect("PATCH", "/shops", { id: shop.id, logo_data_url: dataUrl }, 200);
    check(duplicate.body.logo_asset_id === assetId && assetCount() === afterUpload, "Identical API upload reuses shared asset");
    passed(`${kib}KiB API upload accepted, exact shared bytes resolved, shop reference only, duplicate upload deduplicated`);
    if (invoices.length) {
      await unchanged(invoices);
      passed("earlier invoice unchanged after replacing shop logo with a different image");
    }

    const created = await expect("POST", "/sales", {
      id: randomUUID(), shop_id: shop.id, customer_id: customer.id, logo_ids: [],
      items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000 }], discount: { type: "amount", amount_paise: 0 }
    }, 201);
    const sale = db.prepare("SELECT * FROM sales WHERE id = ?").get(created.body.id);
    checkSnapshot(JSON.parse(sale.shop_snapshot), assetId);
    checkSnapshot(created.body.shop_snapshot, assetId);
    check(created.body.shop_logo_data_url === dataUrl, "Sale detail resolves original image exactly");
    const detail = await expect("GET", `/sales/${sale.id}`, undefined, 200);
    check(isDeepStrictEqual(detail.body, created.body), "Created and fetched invoice responses match");
    passed(`${kib}KiB sale: stored/API snapshot has immutable reference and no inline logo_data_url; resolved bytes match original`);

    const withReference = thousandSales(sale, false), referenceFree = thousandSales(sale, true);
    const baselineSnapshot = JSON.parse(sale.shop_snapshot); delete baselineSnapshot.logo_asset_id;
    results.images.push({ targetKiB: kib, pngBytes: png.length, dataUrlBytes: bytes(dataUrl), uploadStatus: upload.status,
      assetIdBytes: bytes(assetId), assetAddedByUpload: afterUpload - beforeUpload, assetRowValueBytes: rowBytes(asset),
      shopSnapshotBytes: bytes(sale.shop_snapshot), customerSnapshotBytes: bytes(sale.customer_snapshot), salesRowValueBytes: rowBytes(sale),
      referenceFreeSnapshotBytes: bytes(JSON.stringify(baselineSnapshot)), referenceValueBytesPerSale: bytes(sale.shop_snapshot) - bytes(JSON.stringify(baselineSnapshot)),
      isolated1000Sales: { withReference, referenceFree,
        extraBytes1000: withReference.populatedDbBytes - referenceFree.populatedDbBytes },
      isolatedSingleSharedAsset: isolatedTable("shop_logo_assets", [asset]) });
    passed(`${kib}KiB: 1000 deterministic clones and reference-free baseline retain all existing sales indexes`);
    invoices.push({ sale, detail: detail.body });
    fixtureAssets.set(assetId, asset);
  }

  stage = "decoded-limit-rejection";
  // The real generator advances by three compressed bytes here. +3 stays below
  // the schema's transport-string ceiling, exercising the decoded-byte limit.
  for (const target of [150 * 1024 + 3, 151 * 1024]) {
    const oversized = pngNear(target);
    validatePng(oversized);
    check(oversized.length > 150 * 1024, "Oversized real PNG exceeds decoded limit");
    const before = assetCount();
    const response = await expect("PATCH", "/shops", { id: shop.id, logo_data_url: asDataUrl(oversized) }, 422);
    check(response.body.code === "VALIDATION", "Oversized PNG rejected by validation");
    check(assetCount() === before, "Rejected upload creates no asset");
    check(db.prepare("SELECT logo_asset_id FROM shops WHERE id = ?").get(shop.id).logo_asset_id === invoices[1].detail.shop_snapshot.logo_asset_id, "Rejected upload leaves live shop unchanged");
    (results.rejectedUploads ??= []).push({ pngBytes: oversized.length, exceedsLimitByBytes: oversized.length - 150 * 1024, status: response.status });
    passed(`${oversized.length}-byte real PNG rejected with 422 VALIDATION; no asset/shop mutation`);
  }

  stage = "list-routes";
  await lists(shop, customer, invoices);
  stage = "clear-and-reupload";
  const cleared = await expect("PATCH", "/shops", { id: shop.id, logo_data_url: null }, 200);
  check(cleared.body.logo_asset_id === null && cleared.body.logo_data_url === null, "Clearing shop removes current logo reference");
  await unchanged(invoices);
  passed("both complete invoice responses and stored snapshots unchanged after clearing shop logo");
  const lastAsset = [...fixtureAssets.values()].at(-1), countBeforeReupload = assetCount();
  const reused = await expect("PATCH", "/shops", { id: shop.id, logo_data_url: lastAsset.data_url }, 200);
  check(reused.body.logo_asset_id === lastAsset.id && assetCount() === countBeforeReupload, "Reupload after clear reuses original shared asset");
  await unchanged(invoices);
  passed("identical upload after clear reuses original asset; both old invoices remain unchanged");

  stage = "append-only-triggers";
  for (const asset of fixtureAssets.values()) immutableAsset(asset);
  stage = "final-allocation";
  await expect("POST", "/auth/logout", {}, 200);
  cookie = "";
  passed("measurement session logged out");
  results.liveAfter = liveStorage();
  results.sharedFixtureAssets = { distinctRows: fixtureAssets.size,
    dataUrlValueBytes: [...fixtureAssets.values()].reduce((sum, asset) => sum + bytes(asset.data_url), 0),
    rowValueBytes: [...fixtureAssets.values()].reduce((sum, asset) => sum + rowBytes(asset), 0),
    isolatedCombinedAssets: isolatedTable("shop_logo_assets", [...fixtureAssets.values()]),
    liveTableAndIndexesDeltaBytes: results.liveAfter.sharedAssets.allocatedBytes - results.liveBefore.sharedAssets.allocatedBytes };
  results.methods = {
    rowValues: "Sum of UTF-8 stored value bytes; excludes SQLite record headers, B-tree/index overhead, and HTTP response bytes.",
    isolatedSales: "Two independent in-memory sales-only SQLite DBs per PNG; same live schema, all explicit and automatic indexes, page size, deterministic 1000 UUIDs/invoices/insertion order. Only logo_asset_id is removed from the baseline snapshot (property absent, not null). No related rows, triggers, or FK enforcement. Populated DB bytes include sqlite_schema and empty table/index roots; tableAndIndexes excludes sqlite_schema.",
    isolatedAssets: "Independent assets-only DBs with the actual stored row(s), live schema/indexes and same page size. Schema-only and incremental bytes shown. Single-asset figures are not additive because root/packing overhead is shared; combined figure stores each distinct fixture asset once.",
    liveAllocation: "dbstat measures actual page allocation of ALL shared assets plus their indexes in the supplied DB, before/after; not allocation attributable to a single row. Whole DB is logical page_count times page_size, includes schema/other tables/free pages and pre-existing pre-fix invoices. Excludes separate WAL/SHM files and filesystem block usage. No vacuum/checkpoint.",
    functional: "Fixtures/uploads/sales only via local API. Live SQLite is read-only except trigger rejection probes in always-rolled-back transactions. No image/credential/cookie output or fixture files. API fixture rows remain in the disposable DB; no 1000-row clones are persisted."
  };
  results.caveats = [
    "Measurements describe the currently running local Worker with the recorded working tree, not a pristine checkout or Cloudflare production storage/CPU.",
    "Existing migrated assets may be reused (including NULL hashes); zero asset allocation growth on a rerun is not zero initial image storage cost.",
    "Isolated per-table page measurements are not whole invoice-dataset storage and must not be summed as independently allocated live tables.",
    "Exact 153600-byte acceptance is tested; the nearest generated over-boundary PNG is 153603 bytes (+3), not +1."
  ];
  results.ok = true;
}

try { await main(); }
catch (error) {
  // Assertions and native errors can embed images/credentials. Emit only controlled labels.
  results.error = { stage, code: error instanceof MeasurementError ? "CHECK_FAILED" : "LOCAL_MEASUREMENT_ERROR",
    check: error instanceof MeasurementError ? error.message : "Local operation failed; native details suppressed" };
  process.exitCode = 1;
} finally {
  if (cookie && base) {
    try { await request("POST", "/auth/logout", {}); } catch { /* No secret-bearing error output. */ }
    cookie = "";
  }
  db?.close();
}
console.log(JSON.stringify(results, null, 2));
