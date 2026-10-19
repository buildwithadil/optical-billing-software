import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";

const execFileAsync = promisify(execFile);
const base = process.env.CAPACITY_URL;
const fixturePath = process.env.CAPACITY_FIXTURE;
const sqlitePath = process.env.CAPACITY_DB_SQLITE;
const historyCustomer = process.env.CAPACITY_HISTORY_CUSTOMER;
const outputPath = process.env.CAPACITY_OUTPUT;
assert.ok(base && fixturePath && sqlitePath && historyCustomer && outputPath, "CAPACITY_URL, CAPACITY_FIXTURE, CAPACITY_DB_SQLITE, CAPACITY_HISTORY_CUSTOMER and CAPACITY_OUTPUT are required");

const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
let cookie = "";

async function request(method, path, body, allowError = false) {
  const started = performance.now();
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const next = response.headers.get("set-cookie");
  if (next) cookie = next.split(";")[0];
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!allowError) assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
  return { elapsedMs: performance.now() - started, status: response.status, payload };
}

async function login() {
  const result = await request("POST", "/api/auth/login", { username: fixture.username, password: fixture.password });
  assert.equal(result.status, 200);
  return result;
}

async function sqlite(sql) {
  const { stdout } = await execFileAsync("sqlite3", ["-cmd", "PRAGMA query_only = ON", "-json", sqlitePath, sql], { maxBuffer: 16 * 1024 * 1024 });
  return stdout.trim() ? JSON.parse(stdout) : [];
}

async function counts() {
  const rows = await sqlite("SELECT (SELECT COUNT(*) FROM sales) AS sales, (SELECT COUNT(*) FROM sale_items) AS sale_items, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM audit_log) AS audit_log, (SELECT last_seen_at FROM sessions ORDER BY created_at DESC LIMIT 1) AS last_seen_at;");
  return rows[0];
}

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
}

async function samples(name, method, path) {
  await request(method, path);
  const values = [];
  for (let index = 0; index < 5; index += 1) values.push((await request(method, path)).elapsedMs);
  return {
    name,
    samplesMs: values.map((value) => Number(value.toFixed(2))),
    p50Ms: Number(percentile(values, 0.5).toFixed(2)),
    p95Ms: Number(percentile(values, 0.95).toFixed(2))
  };
}

async function measuredSale(itemCount) {
  const before = await counts();
  const sale = await request("POST", "/api/sales", {
    id: randomUUID(),
    shop_id: fixture.gst.id,
    customer_id: historyCustomer,
    items: Array.from({ length: itemCount }, (_, index) => ({ category_name: index % 2 ? "Lens" : "Frame", qty: 1, unit_price_paise: 10000, gst_rate_bp: 0 })),
    discount: { type: "amount", amount_paise: 0 },
    first_payment: { id: randomUUID(), method: "cash", amount_paise: itemCount * 10000 }
  });
  const after = await counts();
  return {
    name: `sale-create-${itemCount}-items`,
    elapsedMs: Number(sale.elapsedMs.toFixed(2)),
    rowDelta: {
      sales: after.sales - before.sales,
      sale_items: after.sale_items - before.sale_items,
      payments: after.payments - before.payments,
      audit_log: after.audit_log - before.audit_log
    }
  };
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
await login();
const normalBefore = await counts();
await request("GET", `/api/reports/today?shop=${fixture.gst.id}`);
const normalAfter = await counts();
const normalGetWrites = normalBefore.last_seen_at === normalAfter.last_seen_at ? 0 : 1;

const endpoints = [
  await samples("home-today", "GET", `/api/reports/today?shop=${fixture.gst.id}`),
  await samples("home-dues", "GET", `/api/reports/dues?shop=${fixture.gst.id}`),
  await samples("sales-list", "GET", `/api/sales?shop=${fixture.gst.id}&limit=25`),
  await samples("sales-name-search", "GET", `/api/sales?shop=${fixture.gst.id}&match=name_invoice&q=Family&limit=25`),
  await samples("sales-phone-search", "GET", `/api/sales?shop=${fixture.gst.id}&q=900000&limit=25`),
  await samples("sales-invoice-search", "GET", `/api/sales?shop=${fixture.gst.id}&match=name_invoice&q=0001&limit=25`),
  await samples("day-report", "GET", `/api/reports/day?shop=${fixture.gst.id}&date=${today}`),
  await samples("customer-history", "GET", `/api/customers/${historyCustomer}`),
  await samples("customer-search", "GET", "/api/customers?q=Family&limit=25")
];

const logins = [];
for (let index = 0; index < 5; index += 1) logins.push((await login()).elapsedMs);
const saleCreates = [await measuredSale(1), await measuredSale(3), await measuredSale(8)];
const balanceSale = await request("POST", "/api/sales", {
  id: randomUUID(), shop_id: fixture.gst.id, customer_id: historyCustomer,
  items: [{ category_name: "Frame", qty: 1, unit_price_paise: 20000, gst_rate_bp: 0 }],
  discount: { type: "amount", amount_paise: 0 },
  first_payment: { id: randomUUID(), method: "cash", amount_paise: 5000 }
});
const balanceBefore = await counts();
const balance = await request("POST", `/api/sales/${balanceSale.payload.id}/payments`, { id: randomUUID(), method: "cash", amount_paise: 15000 });
const balanceAfter = await counts();

const result = {
  generatedAt: new Date().toISOString(),
  database: "local D1 / Wrangler Miniflare",
  targetSales: [1000, 10000, 50000],
  dataset: {
    shops: 2,
    customersAboutPercentOfSales: 40,
    familyCustomersWithUpTo20Sales: true,
    averageItemsPerSale: 2,
    prescriptionsOnPercentOfSales: 60,
    averagePaymentsPerSale: 1.4,
    auditRowsPerSale: 2,
    activeLogos: 7,
    shopLogoConfigured: true
  },
  normalGetWrites,
  endpoints,
  login: { samplesMs: logins.map((value) => Number(value.toFixed(2))), p50Ms: Number(percentile(logins, 0.5).toFixed(2)), p95Ms: Number(percentile(logins, 0.95).toFixed(2)) },
  saleCreates,
  balancePayment: { elapsedMs: Number(balance.elapsedMs.toFixed(2)), status: balance.status, rowDelta: { sales: balanceAfter.sales - balanceBefore.sales, sale_items: balanceAfter.sale_items - balanceBefore.sale_items, payments: balanceAfter.payments - balanceBefore.payments, audit_log: balanceAfter.audit_log - balanceBefore.audit_log } },
  rowsWrittenMethod: "Measured row-count deltas; UPDATEs to invoice_counters and sessions are reported separately by the session timestamp check and are not row-count inserts.",
  limitations: ["Endpoint latency is local client-to-Wrangler time, not Cloudflare CPU time.", "Rows scanned are reported separately as ESTIMATED from EXPLAIN QUERY PLAN and sqlite3 .stats representative statements."]
};
console.log(JSON.stringify(result, null, 2));
