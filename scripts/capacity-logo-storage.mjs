// LOCAL synthetic full-dataset capacity evidence, Node 26, no HTTP/auth/dependencies.
// Default: CAPACITY_SYNTHETIC_ONLY=1 CAPACITY_COPY_DIR=<existing-external-directory> node scripts/capacity-logo-storage.mjs
// Optional legacy copy mode: append --copy-from-sources <1k.sqlite> <10k.sqlite> <50k.sqlite>
// Three positional source paths remain supported. Only synthetic sources are allowed.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, realpathSync, statSync, openSync, closeSync } from "node:fs";
import { isAbsolute, relative, sep, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import { pngNear } from "./measure-logo-snapshot.mjs";
import { TARGET_SALES, FixtureError, check, generatePreLogoFixture, inspectDataset, fixtureProvenance } from "./capacity-logo-fixture.mjs";

const result = { ok: false, generatedSources: [], profiles: [] };
let stage = "configuration", outputDirectory, runId;
const migration = readFileSync(new URL("../migrations/0007_logo_assets.sql", import.meta.url), "utf8");
const customerSearchMigration = readFileSync(new URL("../migrations/0008_customer_search.sql", import.meta.url), "utf8");
function reserveFile(name) {
  const path = join(outputDirectory, name);
  // Exclusive creation prevents overwrites, including on reruns in the same directory.
  closeSync(openSync(path, "wx", 0o600));
  return path;
}
function configure(db) {
  // SQLite journals remain adjacent to the external DB; scratch tables stay in RAM.
  db.exec("PRAGMA temp_store = MEMORY; PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; PRAGMA page_size = 4096");
}
function relinkSyntheticCustomers(db) {
  // Repair NEW-invoice synthetic source copies only; never production/legacy invoices.
  const customers = db.prepare("SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes FROM customers ORDER BY id").all();
  const prescriptions = new Map(db.prepare("SELECT id, customer_id FROM prescriptions ORDER BY created_at, id").all().map((rx) => [rx.customer_id, rx.id]));
  check(customers.length > 20, "Synthetic source must contain more than twenty customers");
  const update = db.prepare("UPDATE sales SET customer_id = ?, prescription_id = ?, customer_snapshot = ? WHERE id = ?");
  for (const [index, sale] of db.prepare("SELECT id FROM sales ORDER BY created_at, id").all().entries()) {
    const customer = customers[index < 400 ? index % 20 : 20 + (index - 400) % (customers.length - 20)];
    const prescription = index % 5 < 3 ? prescriptions.get(customer.id) : null;
    check(prescription !== undefined, "Synthetic copy repair requires an Rx for each Rx-bearing customer's assignment");
    update.run(customer.id, prescription, JSON.stringify(customer), sale.id);
  }
  db.exec(`UPDATE sales SET paid_paise = COALESCE((SELECT SUM(CASE WHEN kind = 'refund' THEN -amount_paise ELSE amount_paise END) FROM payments WHERE sale_id = sales.id), 0);
    INSERT INTO invoice_counters (shop_id, fy, last_seq) SELECT shop_id, fy, MAX(seq) FROM sales GROUP BY shop_id, fy
    ON CONFLICT(shop_id, fy) DO UPDATE SET last_seq = excluded.last_seq`);
}

function main() {
  check(process.env.CAPACITY_SYNTHETIC_ONLY === "1", "CAPACITY_SYNTHETIC_ONLY=1 is required");
  check(Boolean(process.env.CAPACITY_COPY_DIR) && isAbsolute(process.env.CAPACITY_COPY_DIR), "CAPACITY_COPY_DIR must be an explicit existing absolute directory");
  outputDirectory = realpathSync(process.env.CAPACITY_COPY_DIR);
  check(statSync(outputDirectory).isDirectory(), "CAPACITY_COPY_DIR must be an existing directory");
  const repository = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
  const fromRepository = relative(repository, outputDirectory);
  check(isAbsolute(fromRepository) || fromRepository === ".." || fromRepository.startsWith(`..${sep}`), "CAPACITY_COPY_DIR must be outside the repository");
  const args = process.argv.slice(2), explicitCopy = args[0] === "--copy-from-sources";
  const sourceArgs = explicitCopy ? args.slice(1) : args;
  check(sourceArgs.length === 0 && !explicitCopy || sourceArgs.length === 3, "Supply no sources, or three synthetic pre-0007 source paths");
  result.mode = sourceArgs.length ? "copy-from-synthetic-sources" : "generate-from-tracked-migrations";
  result.runtime = { node: process.version, platform: process.platform, arch: process.arch };
  result.provenance = { pre0007: fixtureProvenance, postFixMigrationSha256: createHash("sha256").update(migration).digest("hex"), customerSearchMigrationSha256: createHash("sha256").update(customerSearchMigration).digest("hex") };
  runId = randomUUID();
  const sources = [];
  if (sourceArgs.length) {
    stage = "validate-synthetic-sources";
    for (const source of sourceArgs) {
      const path = realpathSync(source);
      check(statSync(path).isFile(), "Synthetic SQLite source must be an existing file");
      sources.push(path);
    }
  } else {
    for (const sales of TARGET_SALES) {
      stage = `generate-${sales}`;
      const path = reserveFile(`capacity-pre0007-${sales}-${runId}.sqlite`);
      const db = new DatabaseSync(path);
      try {
        configure(db);
        const dataset = generatePreLogoFixture(db, sales);
        db.exec("VACUUM");
        result.generatedSources.push({ file: basename(path), targetSales: sales, ...dataset });
      } finally { db.close(); }
      sources.push(path);
    }
  }

  for (const kib of [40, 150]) {
    // Generate these real images once per profile, then share them across two shops.
    const imageInputs = [0, 256].map((offset) => {
      const image = pngNear(kib * 1024 - offset), dataUrl = `data:image/png;base64,${image.toString("base64")}`;
      return { dataUrl, imageBytes: image.length, dataUrlBytes: Buffer.byteLength(dataUrl) };
    });
    const rows = [];
    for (const [index, source] of sources.entries()) {
      stage = `profile-${kib}-source-${index + 1}`;
      const copyPath = reserveFile(`capacity-logo-${kib}-${TARGET_SALES[index]}-${runId}.sqlite`);
      const original = new DatabaseSync(source, { readOnly: true });
      try {
        original.exec("PRAGMA temp_store = MEMORY");
        check(!original.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'shop_logo_assets'").get(), "Copy mode requires pre-0007 synthetic sources");
        original.prepare("VACUUM INTO ?").run(copyPath);
      } finally { original.close(); }
      const db = new DatabaseSync(copyPath);
      try {
        configure(db);
        const originalForeignKeyViolations = db.prepare("PRAGMA foreign_key_check").all().length;
        db.exec("BEGIN IMMEDIATE");
        try {
          db.exec(migration);
          const addAsset = db.prepare("INSERT INTO shop_logo_assets (id, sha256, data_url, created_at) VALUES (?, ?, ?, ?)");
          const assets = imageInputs.map((image) => {
            const id = randomUUID();
            addAsset.run(id, createHash("sha256").update(image.dataUrl).digest("hex"), image.dataUrl, "2026-10-19T00:00:00.000Z");
            return { id, imageBytes: image.imageBytes, dataUrlBytes: image.dataUrlBytes };
          });
          const shops = db.prepare("SELECT id FROM shops ORDER BY id").all();
          check(shops.length === 2, "Capacity profiles require exactly two synthetic shops");
          const updateShop = db.prepare("UPDATE shops SET logo_asset_id = ?, logo_data_url = NULL WHERE id = ?");
          const updateSnapshot = db.prepare("UPDATE sales SET shop_snapshot = json_set(json_remove(shop_snapshot, '$.logo_data_url'), '$.logo_asset_id', ?) WHERE shop_id = ?");
          for (const [shopIndex, shop] of shops.entries()) {
            updateShop.run(assets[shopIndex].id, shop.id);
            updateSnapshot.run(assets[shopIndex].id, shop.id);
          }
          if (sourceArgs.length) relinkSyntheticCustomers(db);
          db.exec(customerSearchMigration);
          db.exec("COMMIT");
        } catch (error) { db.exec("ROLLBACK"); throw error; }
        db.exec("VACUUM");
        const dataset = inspectDataset(db, { expectedSales: TARGET_SALES[index], strict: !sourceArgs.length, postLogo: true });
        check(db.prepare("SELECT COUNT(*) AS n FROM customer_search_tokens").get().n > 0, "Customer search token backfill must be populated");
        const pageSize = db.prepare("PRAGMA page_size").get().page_size;
        const pageCount = db.prepare("PRAGMA page_count").get().page_count;
        const freelistPages = db.prepare("PRAGMA freelist_count").get().freelist_count;
        check(freelistPages === 0, "Compacted database has no free pages");
        const compactedDatabaseBytes = pageCount * pageSize;
        check(statSync(copyPath).size === compactedDatabaseBytes, "Compacted page allocation equals main SQLite file size");
        const snapshots = db.prepare(`SELECT AVG(length(CAST(shop_snapshot AS BLOB))) AS averageShopSnapshotBytes,
          AVG(length(CAST(customer_snapshot AS BLOB))) AS averageCustomerSnapshotBytes FROM sales`).get();
        const assetAllocation = db.prepare(`SELECT s.type, SUM(d.pgsize) AS allocatedBytes FROM dbstat AS d JOIN sqlite_schema AS s ON s.name = d.name
          WHERE s.tbl_name = 'shop_logo_assets' GROUP BY s.type ORDER BY s.type`).all();
        rows.push({ file: basename(copyPath), sales: dataset.counts.sales, ...dataset, ...snapshots,
          originalForeignKeyViolations, finalForeignKeyViolations: dataset.violations.foreignKeys,
          pageSize, pageCount, freelistPages, compactedDatabaseBytes, distinctNewAssets: 2,
          imageBytes: imageInputs.map((image) => image.imageBytes), dataUrlBytes: imageInputs.map((image) => image.dataUrlBytes),
          sharedAssetAllocation: assetAllocation });
        result.runtime.sqlite ??= db.prepare("SELECT sqlite_version() AS version").get().version;
      } finally { db.close(); }
    }
    const ordered = rows.sort((left, right) => left.sales - right.sales);
    check(ordered.length === 3 && ordered[2].sales > ordered[1].sales, "Three increasing capacity scales required");
    const slope = (ordered[2].compactedDatabaseBytes - ordered[1].compactedDatabaseBytes) / (ordered[2].sales - ordered[1].sales);
    check(slope > 0, "Measured capacity slope must be positive");
    const baseline = Math.max(18000000, ordered[1].compactedDatabaseBytes - slope * ordered[1].sales);
    result.profiles.push({ logoKiB: kib, measured: ordered, incrementalBytesPerSale: slope, conservativeBaselineBytes: baseline,
      estimatedYearsTo5GB: [50, 150, 300, 600].map((daily) => ({ dailySales: daily, years: (5000000000 - baseline) / (365 * daily * slope) })) });
  }
  result.method = {
    dataset: "MEASURED full compacted synthetic SQLite datasets, including all related rows, shared assets, search tokens, schema, and every index from migrations 0001-0008. Default sources are built solely from tracked migrations 0001-0006 plus scripts/dev-only/seed.sql, without API/auth/server or previous capacity files.",
    defaultDistribution: "Exactly 1000/10000/50000 sales; 2 shops; 40% as many customers; 20 family customers each with 20 sales, others evenly spread; 2 items/sale; one valid prescription per Rx-bearing sale (60%); 1.4 payments/sale (60% full, 40% advance+balance); 2 audit rows/sale; all sales reference seven brand logos; full shop/customer snapshot metadata.",
    copyMode: "Optional three pre-0007 SYNTHETIC sources opened read-only and VACUUM-copied. Only copies have synthetic customer/Rx links, customer snapshots, paid caches and invoice counters normalized. Related row counts retained; source counts may include prior API fixture rows beyond nominal scales.",
    logoReplacement: "Only hypothetical NEW-invoice synthetic snapshots are rewritten to references. Two distinct real 300px PNGs per profile are shared across shops. Migration-created placeholder assets are retained. Real/production invoices are out of scope.",
    storage: "MEASURED post-VACUUM page_count times page_size, verified equal to main file length with zero freelist pages. This is whole-dataset storage, not isolated table cost. WAL/SHM, churn/fragmentation, filesystem blocks and D1 metadata are excluded.",
    projection: "ESTIMATED years use the measured 10000-to-50000 slope, decimal 5GB (5000000000 bytes), 365 days/year, and at least 18000000 baseline bytes. Local SQLite evidence, not D1 size_after or a quota approval.",
    creation: "Every DB and SQLite journal is confined to the explicit existing external CAPACITY_COPY_DIR. Exclusive file reservation prevents overwrites. Temporary SQLite work stays in memory. Outputs retain generated pre-0007 sources for optional copy-mode reproduction."
  };
  result.caveats = [
    "Deterministic synthetic UUIDs, fixed timestamps/metadata, fully paid active invoices, and fixed 2-audit-row density define this workload; actual customer text, open dues, refunds, extra audit history and fragmentation change storage.",
    "Seven brand images are about 24 KiB decoded each. Shop-logo profiles use approximately 40 or 150 KiB decoded per shop. Additional distinct logo revisions grow the shared asset table.",
    "Projections extrapolate this workload beyond measured scales and retain the pre-existing conservative 18 MB floor."
  ];
  result.ok = true;
}

try { main(); }
catch (error) {
  result.error = { stage, code: error instanceof FixtureError ? "CHECK_FAILED" : "LOCAL_CAPACITY_ERROR",
    check: error instanceof FixtureError ? error.message : "Local operation failed; native details suppressed" };
  process.exitCode = 1;
}
console.log(JSON.stringify(result, null, 2));
