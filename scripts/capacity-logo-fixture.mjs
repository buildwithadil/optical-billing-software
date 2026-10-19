// Pure synthetic fixture builder. The caller owns/reserves the external SQLite file.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pngNear } from "./measure-logo-snapshot.mjs";

export class FixtureError extends Error {}
export function check(condition, label) { if (!condition) throw new FixtureError(label); }
export const TARGET_SALES = [1000, 10000, 50000];
const at = "2026-03-01T04:30:00.000Z", fy = "26-27";
const uuid = (kind, index) => `00000000-0000-4${kind}00-8000-${(index + 1).toString(16).padStart(12, "0")}`;
const migrationNames = ["0001_init.sql", "0002_phase8_indexes.sql", "0003_final_fixes.sql", "0004_invoice_v2.sql", "0005_phone2.sql", "0006_perf.sql"];
const sourceFiles = [...migrationNames.map((name) => `migrations/${name}`), "scripts/dev-only/seed.sql"];
const sources = sourceFiles.map((path) => ({ path, sql: readFileSync(new URL(`../${path}`, import.meta.url), "utf8") }));
export const fixtureProvenance = sources.map(({ path, sql }) => ({ path, sha256: createHash("sha256").update(sql).digest("hex") }));
let images;
function fixtureImages() {
  images ??= {
    placeholder: `data:image/png;base64,${pngNear(1024).toString("base64")}`,
    // Seven small, distinct real brand images; each data URL remains below 40 KiB.
    brands: Array.from({ length: 7 }, (_, index) => `data:image/png;base64,${pngNear(24 * 1024 - index * 64).toString("base64")}`)
  };
  return images;
}

function inserter(db, table, columns) {
  const fields = columns.split(" ");
  const statement = db.prepare(`INSERT INTO ${table} (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`);
  return (row) => statement.run(...fields.map((field) => row[field] ?? null));
}

const shopFields = ["id", "name", "legal_name", "address", "city", "state", "state_code", "pincode", "phone", "phone2", "email", "gstin", "tax_inclusive", "upi_vpa", "upi_payee_name", "invoice_prefix", "invoice_format", "invoice_accent", "invoice_header", "invoice_footer", "invoice_terms", "paper_format"];
const customerFields = ["id", "name", "phone", "alt_phone", "email", "address", "state_code", "dob", "notes"];
const selectFields = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field]]));

export function generatePreLogoFixture(db, salesCount) {
  check(TARGET_SALES.includes(salesCount), "Supported generated target required");
  check(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type = 'table'").get().n === 0, "Generator requires an empty reserved database");
  for (const source of sources) db.exec(source.sql);
  check(db.prepare("PRAGMA foreign_keys").get().foreign_keys === 1, "Foreign keys enabled while generating");
  const logo = fixtureImages(), customerCount = salesCount * 0.4;
  const customers = [], shops = db.prepare("SELECT * FROM shops ORDER BY id").all();
  check(shops.length === 2, "Tracked seed creates exactly two shops");
  const staff = [uuid("a", 0), uuid("a", 1), uuid("a", 2)];
  const brands = logo.brands.map((_, index) => uuid("b", index));
  const categoryIds = db.prepare("SELECT id FROM categories WHERE name IN ('Frame', 'Lens') ORDER BY name").all().map((row) => row.id);
  const lensNames = ["Single Vision", "Bifocal", "Progressive"];
  const addUser = inserter(db, "users", "id username name role password_hash active created_at");
  const addAccess = inserter(db, "user_shops", "user_id shop_id");
  const addSetting = inserter(db, "settings", "key value updated_at updated_by");
  const addBrand = inserter(db, "brand_logos", "id name data_url sort_order active created_at");
  const addLens = inserter(db, "lens_names", "id name sort_order active created_by created_at");
  const addCustomer = inserter(db, "customers", "id name phone alt_phone email address state_code dob notes created_by created_at updated_at");
  const addRx = inserter(db, "prescriptions", "id customer_id rx_date r_sph r_cyl r_axis r_add l_sph l_cyl l_axis l_add pd_total r_pd l_pd r_prism r_base l_prism l_base r_va l_va purpose doctor_name notes created_by created_at");
  const addSale = inserter(db, "sales", "id shop_id customer_id prescription_id fy seq invoice_no status subtotal_paise discount_paise taxable_paise cgst_paise sgst_paise igst_paise round_off_paise total_paise gst_applied tax_inclusive shop_snapshot customer_snapshot notes created_by created_at delivery_date logo_ids paid_paise");
  const addItem = inserter(db, "sale_items", "id sale_id sort_order category_id product_id category_name name details_json qty unit_price_paise gross_paise discount_paise hsn gst_rate_bp taxable_paise tax_paise line_total_paise");
  const addPayment = inserter(db, "payments", "id sale_id kind method amount_paise upi_ref note received_by received_at");
  const addAudit = inserter(db, "audit_log", "id user_id shop_id action entity entity_id meta_json at");
  const updateShop = db.prepare(`UPDATE shops SET name = ?, legal_name = ?, address = ?, city = ?, state = ?, state_code = ?, pincode = ?,
    phone = ?, phone2 = ?, email = ?, gstin = ?, tax_inclusive = ?, upi_vpa = ?, upi_payee_name = ?, logo_data_url = ?,
    invoice_accent = ?, invoice_header = ?, invoice_footer = ?, invoice_terms = ?, paper_format = ?, created_at = ?, updated_at = ? WHERE id = ?`);
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [index, id] of staff.entries()) {
      // Disabled records with an empty hash are metadata/FK fixtures, not credentials.
      addUser({ id, username: `synthetic-disabled-${index}`, name: index ? `Synthetic Shopkeeper ${index}` : "Synthetic Administrator",
        role: index ? "shopkeeper" : "admin", password_hash: "", active: 0, created_at: at });
    }
    for (const [index, shop] of shops.entries()) {
      Object.assign(shop, {
        name: `Synthetic Optical ${index + 1}`, legal_name: `Synthetic Optical Company ${index + 1}`,
        address: `${12 + index * 36} Synthetic Market Road, Floor 1`, city: "Pune", state: "Maharashtra", state_code: "27", pincode: "411001",
        phone: `900000000${index + 1}`, phone2: `0204000000${index + 1}`, email: `shop${index + 1}@example.invalid`,
        gstin: index ? "27ABCDE1234F1Z5" : null, tax_inclusive: 1,
        upi_vpa: `synthetic-shop${index + 1}@upi`, upi_payee_name: `Synthetic Optical ${index + 1}`, logo_data_url: logo.placeholder,
        invoice_accent: "#2563eb", invoice_header: "Synthetic optical care and eyewear",
        invoice_footer: "Thank you for visiting our synthetic fixture shop.", invoice_terms: "Keep this invoice for reference. Synthetic measurement only.",
        paper_format: index ? "A4" : "5X7", created_at: at, updated_at: at
      });
      const fields = ["name", "legal_name", "address", "city", "state", "state_code", "pincode", "phone", "phone2", "email", "gstin", "tax_inclusive", "upi_vpa", "upi_payee_name", "logo_data_url", "invoice_accent", "invoice_header", "invoice_footer", "invoice_terms", "paper_format", "created_at", "updated_at", "id"];
      updateShop.run(...fields.map((field) => shop[field]));
      addAccess({ user_id: staff[0], shop_id: shop.id });
      addAccess({ user_id: staff[index + 1], shop_id: shop.id });
    }
    addSetting({ key: "theme", value: JSON.stringify({ appName: "Synthetic Optical", accent: "#2563eb", radius: "soft", font: "system", defaultMode: "auto", logoDataUrl: logo.placeholder }), updated_at: at, updated_by: staff[0] });
    addSetting({ key: "general", value: JSON.stringify({ appName: "Synthetic Optical", defaultTaxInclusive: true, invoiceDefaultFormat: "{PREFIX}/{FY}/{SEQ4}", invoiceDefaultPaperFormat: "5X7" }), updated_at: at, updated_by: staff[0] });
    for (const [index, id] of brands.entries()) addBrand({ id, name: `Synthetic Brand ${index + 1}`, data_url: logo.brands[index], sort_order: index, active: 1, created_at: at });
    for (const [index, name] of lensNames.entries()) addLens({ id: uuid("c", index), name, sort_order: index, active: 1, created_by: staff[0], created_at: at });
    db.prepare("UPDATE categories SET kind = 'frame', requires_rx = 0 WHERE id = ?").run(categoryIds[0]);
    db.prepare("UPDATE categories SET kind = 'lens', requires_rx = 1 WHERE id = ?").run(categoryIds[1]);
    for (let index = 0; index < customerCount; index++) {
      const ordinal = String(index + 1).padStart(5, "0");
      const customer = { id: uuid("d", index), name: `Synthetic ${index < 20 ? "Family " : ""}Customer ${ordinal}`,
        phone: String(9000000000 + (index < 20 ? Math.floor(index / 4) : index)), alt_phone: index % 3 === 0 ? String(9100000000 + index) : null,
        email: `customer${ordinal}@example.invalid`, address: `${index + 1} Synthetic Residential Lane, Pune`, state_code: "27",
        dob: `1980-${String(1 + index % 12).padStart(2, "0")}-${String(1 + index % 28).padStart(2, "0")}`,
        notes: "Synthetic customer history for storage measurement", created_by: staff[0], created_at: at, updated_at: at };
      addCustomer(customer); customers.push(selectFields(customer, customerFields));
    }
    const shopSnapshots = shops.map((shop, index) => JSON.stringify({ ...selectFields(shop, shopFields), tax_inclusive: true, logo_data_url: logo.placeholder, billed_by: `Synthetic Shopkeeper ${index + 1}` }));
    const customerSnapshots = customers.map((customer) => JSON.stringify(customer));
    const logoIds = JSON.stringify(brands), sequences = [0, 0];
    for (let index = 0; index < salesCount; index++) {
      const shopIndex = index % 2, shop = shops[shopIndex], userId = staff[shopIndex + 1];
      const customerIndex = index < 400 ? index % 20 : 20 + (index - 400) % (customerCount - 20);
      const customer = customers[customerIndex], id = uuid("1", index), rxId = index % 5 < 3 ? uuid("2", index) : null;
      const created = new Date(Date.UTC(2026, 3, 1, 4, 30) + index * 60000), createdAt = created.toISOString();
      if (rxId) addRx({ id: rxId, customer_id: customer.id, rx_date: createdAt.slice(0, 10),
        r_sph: -1 - index % 8 * 0.25, r_cyl: -0.5, r_axis: 90, r_add: 1.25,
        l_sph: -1.25 - index % 8 * 0.25, l_cyl: -0.75, l_axis: 85, l_add: 1.25,
        pd_total: 62, r_pd: 31, l_pd: 31, r_prism: index % 10 === 0 ? "0.5" : null, r_base: index % 10 === 0 ? "OUT" : null,
        l_prism: null, l_base: null, r_va: "6/6", l_va: "6/6", purpose: "distance", doctor_name: "Dr Synthetic Fixture",
        notes: "Synthetic versioned prescription for measurement", created_by: userId, created_at: createdAt });
      const amounts = [10000 * (1 + index % 5), 20000 * (1 + index % 3)];
      const taxable = amounts[0] + amounts[1], tax = shopIndex ? taxable * 12 / 100 : 0, total = taxable + tax;
      const sequence = ++sequences[shopIndex], splitPayment = index % 5 < 2;
      addSale({ id, shop_id: shop.id, customer_id: customer.id, prescription_id: rxId, fy, seq: sequence,
        invoice_no: `${shop.invoice_prefix}/${fy}/${String(sequence).padStart(4, "0")}`, status: "active",
        subtotal_paise: total, discount_paise: 0, taxable_paise: taxable, cgst_paise: tax / 2, sgst_paise: tax / 2, igst_paise: 0,
        round_off_paise: 0, total_paise: total, gst_applied: shopIndex, tax_inclusive: 1,
        shop_snapshot: shopSnapshots[shopIndex], customer_snapshot: customerSnapshots[customerIndex],
        notes: "Synthetic eyewear purchase; frame and prescription lens", created_by: userId, created_at: createdAt,
        delivery_date: new Date(created.getTime() + 7 * 86400000).toISOString().slice(0, 10), logo_ids: logoIds, paid_paise: total });
      for (let item = 0; item < 2; item++) {
        const itemTax = shopIndex ? amounts[item] * 12 / 100 : 0, gross = amounts[item] + itemTax;
        addItem({ id: uuid("3", index * 2 + item), sale_id: id, sort_order: item, category_id: categoryIds[item], product_id: null,
          category_name: item ? "Lens" : "Frame", name: item ? "Lens" : "Frame", details_json: item ? JSON.stringify({ lens_name: lensNames[index % 3] }) : null,
          qty: 1, unit_price_paise: gross, gross_paise: gross, discount_paise: 0, hsn: null, gst_rate_bp: shopIndex ? 1200 : 0,
          taxable_paise: amounts[item], tax_paise: itemTax, line_total_paise: gross });
      }
      let lastPayment;
      for (let payment = 0; payment < (splitPayment ? 2 : 1); payment++) {
        const method = (index + payment) % 2 ? "upi" : "cash";
        lastPayment = { id: uuid("4", index * 2 + payment), sale_id: id, kind: splitPayment ? (payment ? "balance" : "advance") : "full",
          method, amount_paise: splitPayment ? total / 2 : total, upi_ref: method === "upi" ? String(10000000 + index) : null,
          note: payment ? "Synthetic balance collection" : "Synthetic initial payment", received_by: userId,
          received_at: new Date(created.getTime() + payment * 86400000).toISOString() };
        addPayment(lastPayment);
      }
      addAudit({ id: uuid("5", index * 2), user_id: userId, shop_id: shop.id, action: "sale.create", entity: "sales", entity_id: id,
        meta_json: JSON.stringify({ invoice_no: `${shop.invoice_prefix}/${fy}/${String(sequence).padStart(4, "0")}`, total_paise: total, item_count: 2,
          gst_applied: Boolean(shopIndex), first_payment_paise: splitPayment ? total / 2 : total }), at: createdAt });
      addAudit({ id: uuid("5", index * 2 + 1), user_id: userId, shop_id: shop.id, action: "payment.add", entity: "payments", entity_id: lastPayment.id,
        meta_json: JSON.stringify({ sale_id: id, kind: lastPayment.kind, method: lastPayment.method, amount_paise: lastPayment.amount_paise,
          payment_count: splitPayment ? 2 : 1 }), at: lastPayment.received_at });
    }
    const addCounter = inserter(db, "invoice_counters", "shop_id fy last_seq");
    shops.forEach((shop, index) => addCounter({ shop_id: shop.id, fy, last_seq: sequences[index] }));
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  return inspectDataset(db, { expectedSales: salesCount, strict: true });
}

export function inspectDataset(db, { expectedSales, strict = false, postLogo = false } = {}) {
  const counts = {};
  for (const table of ["shops", "users", "user_shops", "settings", "categories", "lens_names", "products", "customers", "prescriptions", "sales", "sale_items", "payments", "audit_log", "brand_logos", "invoice_counters", "sessions", "login_attempts"]) {
    counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  }
  const count = (sql, ...parameters) => db.prepare(sql).get(...parameters).n;
  const violations = {
    foreignKeys: db.prepare("PRAGMA foreign_key_check").all().length,
    ledgerMismatchSales: count(`SELECT COUNT(*) AS n FROM sales AS s WHERE paid_paise <> COALESCE((SELECT SUM(CASE WHEN kind = 'refund' THEN -amount_paise ELSE amount_paise END) FROM payments WHERE sale_id = s.id), 0)`),
    invalidPaidTotals: count("SELECT COUNT(*) AS n FROM sales WHERE paid_paise < 0 OR paid_paise > total_paise"),
    prescriptionCustomerMismatch: count("SELECT COUNT(*) AS n FROM sales AS s JOIN prescriptions AS p ON p.id = s.prescription_id WHERE p.customer_id <> s.customer_id"),
    customerSnapshotMismatch: count("SELECT COUNT(*) AS n FROM sales WHERE json_extract(customer_snapshot, '$.id') IS NOT customer_id"),
    shopSnapshotMismatch: count("SELECT COUNT(*) AS n FROM sales WHERE json_extract(shop_snapshot, '$.id') IS NOT shop_id"),
    missingBrandReferences: count("SELECT COUNT(*) AS n FROM sales AS s, json_each(s.logo_ids) AS j LEFT JOIN brand_logos AS b ON b.id = j.value WHERE b.id IS NULL"),
    invalidInvoiceCounters: count(`SELECT COUNT(*) AS n FROM (SELECT shop_id, fy, MAX(seq) AS maximum FROM sales GROUP BY shop_id, fy) AS s LEFT JOIN invoice_counters AS c ON c.shop_id = s.shop_id AND c.fy = s.fy WHERE c.last_seq IS NOT s.maximum`)
  };
  if (postLogo) {
    counts.shop_logo_assets = count("SELECT COUNT(*) AS n FROM shop_logo_assets");
    violations.inlineSnapshotLogos = count("SELECT COUNT(*) AS n FROM sales WHERE json_type(shop_snapshot, '$.logo_data_url') IS NOT NULL");
    violations.missingSnapshotAssets = count("SELECT COUNT(*) AS n FROM sales AS s LEFT JOIN shop_logo_assets AS a ON a.id = json_extract(s.shop_snapshot, '$.logo_asset_id') WHERE a.id IS NULL");
    violations.inlineShopLogos = count("SELECT COUNT(*) AS n FROM shops WHERE logo_data_url IS NOT NULL");
  }
  for (const [name, value] of Object.entries(violations)) check(value === 0, `Dataset invariant failed: ${name}`);
  const distributions = {
    salesPerShop: db.prepare("SELECT COUNT(*) AS sales FROM sales GROUP BY shop_id ORDER BY shop_id").all().map((row) => row.sales),
    rxReferencedSales: count("SELECT COUNT(*) AS n FROM sales WHERE prescription_id IS NOT NULL"),
    distinctReferencedPrescriptions: count("SELECT COUNT(DISTINCT prescription_id) AS n FROM sales"),
    salesWithSevenBrandReferences: count("SELECT COUNT(*) AS n FROM sales WHERE json_array_length(logo_ids) = 7"),
    paymentKinds: Object.fromEntries(db.prepare("SELECT kind, COUNT(*) AS n FROM payments GROUP BY kind ORDER BY kind").all().map((row) => [row.kind, row.n])),
    fullyPaidSales: count("SELECT COUNT(*) AS n FROM sales WHERE paid_paise = total_paise"),
    invoiceSequenceGapGroups: count("SELECT COUNT(*) AS n FROM (SELECT shop_id, fy FROM sales GROUP BY shop_id, fy HAVING MIN(seq) <> 1 OR MAX(seq) <> COUNT(*))")
  };
  if (strict) {
    const n = expectedSales;
    for (const [table, expected] of Object.entries({ shops: 2, users: 3, customers: n * 0.4, prescriptions: n * 0.6, sales: n, sale_items: n * 2, payments: n * 1.4, audit_log: n * 2, brand_logos: 7, invoice_counters: 2 })) {
      check(counts[table] === Math.round(expected), `Generated row count failed: ${table}`);
    }
    check(distributions.rxReferencedSales === n * 0.6 && distributions.distinctReferencedPrescriptions === n * 0.6, "Generated Rx references are exactly 60%, each valid version used once");
    check(distributions.salesWithSevenBrandReferences === n && distributions.fullyPaidSales === n && distributions.invoiceSequenceGapGroups === 0, "Generated brands, paid totals, gap-free sequences");
    check(distributions.salesPerShop.every((sales) => sales === n / 2), "Generated sales equally divided between two shops");
    const familyIds = Array.from({ length: 20 }, (_, index) => uuid("d", index));
    const family = db.prepare(`SELECT COUNT(*) AS customers, MIN(n) AS minSales, MAX(n) AS maxSales, SUM(n) AS sales FROM (SELECT customer_id, COUNT(*) AS n FROM sales WHERE customer_id IN (${familyIds.map(() => "?").join(",")}) GROUP BY customer_id)`).get(...familyIds);
    check(family.customers === 20 && family.minSales === 20 && family.maxSales === 20 && family.sales === 400, "Twenty family customers each have twenty sales");
    const other = db.prepare(`SELECT COUNT(*) AS customers, MIN(n) AS minSales, MAX(n) AS maxSales FROM (SELECT customer_id, COUNT(*) AS n FROM sales WHERE customer_id NOT IN (${familyIds.map(() => "?").join(",")}) GROUP BY customer_id)`).get(...familyIds);
    check(other.customers === counts.customers - 20 && other.maxSales - other.minSales <= 1, "Other sales evenly spread over every remaining customer");
    distributions.familyCustomers = family.customers; distributions.familySales = family.sales;
    distributions.otherCustomers = other.customers; distributions.otherCustomerMinSales = other.minSales; distributions.otherCustomerMaxSales = other.maxSales;
    const requiredShopFields = [...shopFields, "billed_by", postLogo ? "logo_asset_id" : "logo_data_url"];
    for (const [column, fields] of [["shop_snapshot", requiredShopFields], ["customer_snapshot", customerFields]]) {
      check(count(`SELECT COUNT(*) AS n FROM sales WHERE ${fields.map(() => `json_type(${column}, ?) IS NULL`).join(" OR ")}`, ...fields.map((field) => `$.${field}`)) === 0, "Generated snapshot includes full metadata fields");
    }
    check(count("SELECT COUNT(*) AS n FROM sales AS s WHERE (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id) <> 2") === 0, "Exactly two items on each generated sale");
    check(count("SELECT COUNT(*) AS n FROM sales AS s WHERE (SELECT SUM(line_total_paise) FROM sale_items WHERE sale_id = s.id) <> total_paise") === 0, "Generated item and sale totals reconcile");
  }
  check(db.prepare("PRAGMA integrity_check").get().integrity_check === "ok", "SQLite integrity check passed");
  return { counts, distributions, violations, integrityCheck: "ok" };
}
