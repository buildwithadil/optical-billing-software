import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";

const config = process.env.CAPACITY_WRANGLER_CONFIG;
const persistTo = process.env.CAPACITY_PERSIST_TO;
const database = process.env.CAPACITY_DATABASE ?? "DB";
const base = process.env.CAPACITY_URL;
const fixturePath = process.env.CAPACITY_FIXTURE;
const sqlitePath = process.env.CAPACITY_DB_SQLITE;
const outputPath = process.env.CAPACITY_OUTPUT;
const targets = (process.env.CAPACITY_TARGETS ?? "1000,10000,50000").split(",").map(Number);

for (const [name, value] of Object.entries({ config, persistTo, base, fixturePath, sqlitePath, outputPath })) {
  assert.ok(value, `${name} is required`);
}
assert.ok(targets.every((target) => Number.isInteger(target) && target > 0), "CAPACITY_TARGETS must contain positive integers");

const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
const shop = fixture.plain;
const customer = fixture.customer;
const createdBy = fixture.plainSale.created_by;
const fy = fixture.plainSale.fy;
const temporary = await mkdtemp(join(tmpdir(), "optical-capacity-"));

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function uuid(index, kind) {
  const suffix = index.toString(16).padStart(12, "0");
  return `00000000-0000-4${kind}00-8000-${suffix}`;
}

function snapshot(value) {
  return sqlText(JSON.stringify(value));
}

function insertSql(index) {
  const saleId = uuid(index, "1");
  const itemId = uuid(index, "2");
  const paymentId = uuid(index, "3");
  const auditId = uuid(index, "4");
  // Leave an unused sequence between synthetic rows so the measured API sale
  // can allocate the next counter value without colliding with the next batch.
  const seq = 100_000 + index * 2;
  const createdAt = `2026-10-${String(1 + (index % 19)).padStart(2, "0")}T12:00:00.000Z`;
  const invoice = `${shop.invoice_prefix}/${fy}/${String(seq).padStart(6, "0")}`;
  const shopSnapshot = {
    id: shop.id,
    name: shop.name,
    state_code: shop.state_code,
    gstin: shop.gstin,
    tax_inclusive: shop.tax_inclusive,
    upi_vpa: shop.upi_vpa,
    upi_payee_name: shop.upi_payee_name,
    invoice_prefix: shop.invoice_prefix,
    invoice_format: shop.invoice_format,
    paper_format: shop.paper_format,
    billed_by: "Readiness Admin"
  };
  const customerSnapshot = {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    state_code: customer.state_code
  };
  return [
    `INSERT INTO sales (id, shop_id, customer_id, fy, seq, invoice_no, status, subtotal_paise, discount_paise, taxable_paise, total_paise, gst_applied, tax_inclusive, shop_snapshot, customer_snapshot, created_by, created_at) VALUES (${sqlText(saleId)}, ${sqlText(shop.id)}, ${sqlText(customer.id)}, ${sqlText(fy)}, ${seq}, ${sqlText(invoice)}, 'active', 10000, 0, 10000, 10000, 0, 1, ${snapshot(shopSnapshot)}, ${snapshot(customerSnapshot)}, ${sqlText(createdBy)}, ${sqlText(createdAt)});`,
    `INSERT INTO sale_items (id, sale_id, sort_order, category_name, name, qty, unit_price_paise, gross_paise, discount_paise, gst_rate_bp, taxable_paise, tax_paise, line_total_paise) VALUES (${sqlText(itemId)}, ${sqlText(saleId)}, 0, 'Frame', 'Frame', 1, 10000, 10000, 0, 0, 10000, 0, 10000);`,
    `INSERT INTO payments (id, sale_id, kind, method, amount_paise, received_by, received_at) VALUES (${sqlText(paymentId)}, ${sqlText(saleId)}, 'full', 'cash', 10000, ${sqlText(createdBy)}, ${sqlText(createdAt)});`,
    `INSERT INTO audit_log (id, user_id, shop_id, action, entity, entity_id, meta_json, at) VALUES (${sqlText(auditId)}, ${sqlText(createdBy)}, ${sqlText(shop.id)}, 'sale.create', 'sales', ${sqlText(saleId)}, '{}', ${sqlText(createdAt)});`
  ].join("\n");
}

async function runWrangler(args) {
  const child = spawn("npx", ["--no-install", "wrangler", ...args], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 0, `wrangler failed: ${stderr || stdout}`);
  return JSON.parse(stdout);
}

async function seedTo(target, current) {
  if (target <= current) return;
  const sqlPath = join(temporary, `seed-${target}.sql`);
  const statements = [];
  for (let index = current + 1; index <= target; index += 1) statements.push(insertSql(index));
  statements.push(`INSERT INTO invoice_counters (shop_id, fy, last_seq) VALUES (${sqlText(shop.id)}, ${sqlText(fy)}, ${100_000 + target * 2}) ON CONFLICT(shop_id, fy) DO UPDATE SET last_seq = MAX(last_seq, excluded.last_seq);`);
  await writeFile(sqlPath, `${statements.join("\n")}\n`);
  await runWrangler(["d1", "execute", database, "--local", "--config", config, "--persist-to", persistTo, `--file=${sqlPath}`, "--json"]);
}

async function request(cookie, method, path, body) {
  const started = performance.now();
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const elapsedMs = performance.now() - started;
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
  return { elapsedMs, payload: text ? JSON.parse(text) : null };
}

async function login() {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
    body: JSON.stringify({ username: fixture.username, password: fixture.password })
  });
  assert.equal(response.status, 200, `capacity login: ${response.status}`);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "capacity login returns a cookie");
  return setCookie.split(";")[0];
}

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
}

async function footprint() {
  const candidates = [sqlitePath, `${sqlitePath}-wal`, `${sqlitePath}-shm`];
  const sizes = await Promise.all(candidates.map(async (path) => {
    try { return (await stat(path)).size; } catch { return 0; }
  }));
  return { mainBytes: sizes[0], walBytes: sizes[1], shmBytes: sizes[2], totalBytes: sizes.reduce((sum, size) => sum + size, 0) };
}

const samples = [];
let current = 0;
let cookie = await login();
for (const target of targets.sort((left, right) => left - right)) {
  await seedTo(target, current);
  current = target;
  const invoice = `${shop.invoice_prefix}/${fy}/${String(100_000 + target * 2).padStart(6, "0")}`;
  const workloads = [
    ["sales-list", "GET", `/api/sales?shop=${shop.id}`],
    ["sales-invoice-search", "GET", `/api/sales?shop=${shop.id}&q=${encodeURIComponent(invoice)}`],
    ["day-report", "GET", `/api/reports/day?shop=${shop.id}&date=2026-10-19`],
    ["dues-report", "GET", `/api/reports/dues?shop=${shop.id}`],
    ["customer-history", "GET", `/api/customers/${customer.id}`]
  ];
  const measurements = {};
  for (const [name, method, path] of workloads) {
    await request(cookie, method, path);
    const times = [];
    for (let run = 0; run < 5; run += 1) times.push((await request(cookie, method, path)).elapsedMs);
    measurements[name] = {
      samplesMs: times.map((value) => Number(value.toFixed(2))),
      medianMs: Number(percentile(times, 0.5).toFixed(2)),
      p95Ms: Number(percentile(times, 0.95).toFixed(2))
    };
  }
  const writeSale = {
    id: uuid(target, "5"),
    shop_id: shop.id,
    customer_id: customer.id,
    items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000, gst_rate_bp: 0 }],
    discount: { type: "amount", amount_paise: 0 },
    first_payment: { id: uuid(target, "6"), method: "cash", amount_paise: 10000 }
  };
  const write = await request(cookie, "POST", "/api/sales", writeSale);
  measurements["sale-create"] = { samplesMs: [Number(write.elapsedMs.toFixed(2))], medianMs: Number(write.elapsedMs.toFixed(2)), p95Ms: Number(write.elapsedMs.toFixed(2)) };
  const dbResult = await runWrangler(["d1", "execute", database, "--local", "--config", config, "--persist-to", persistTo, "--command", "SELECT COUNT(*) AS sales, (SELECT COUNT(*) FROM sale_items) AS sale_items, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM audit_log) AS audit_log FROM sales", "--json"]);
  samples.push({ targetSales: target + 1, syntheticSales: target, rowCounts: dbResult[0]?.results?.[0] ?? null, footprint: await footprint(), measurements, localD1Meta: dbResult[0]?.meta ?? null });
}

const result = {
  generatedAt: new Date().toISOString(),
  database: "local D1 / Wrangler Miniflare",
  targetSales: samples.map((sample) => sample.targetSales),
  samples,
  method: {
    syntheticRowsPerSale: { sales: 1, sale_items: 1, payments: 1, audit_log: 1 },
    querySamples: 5,
    warmedBeforeSampling: true,
    storageIncludes: ["SQLite main file", "SQLite WAL", "SQLite shared memory file"],
    d1QueryMeta: "Local Wrangler returned duration only; rows_read, rows_written, and size_after were not exposed."
  },
  limitations: [
    "Local SQLite timings are directional and are not a Cloudflare edge or Free-plan CPU measurement.",
    "Synthetic sales use one customer, one item, one full cash payment, and one audit row per sale.",
    "The app session refresh writes once per authenticated request, so endpoint timings include that production behavior."
  ]
};
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
await rm(temporary, { recursive: true, force: true });
