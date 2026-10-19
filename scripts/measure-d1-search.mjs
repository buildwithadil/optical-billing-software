// Staging-only D1 metadata probe. Refuses hosts not explicitly listed by the caller.
import assert from "node:assert/strict";

const base = process.env.D1_MEASURE_URL;
const allowed = (process.env.D1_MEASURE_ALLOWED_HOSTS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
const username = process.env.D1_MEASURE_USERNAME;
const password = process.env.D1_MEASURE_PASSWORD;
const shop = process.env.D1_MEASURE_SHOP_ID;
assert.ok(base && username && password && shop, "Set D1_MEASURE_URL, D1_MEASURE_ALLOWED_HOSTS, D1_MEASURE_USERNAME, D1_MEASURE_PASSWORD and D1_MEASURE_SHOP_ID");
const url = new URL(base);
assert.ok(allowed.includes(url.host), `Refusing host ${url.host}; it is not in D1_MEASURE_ALLOWED_HOSTS`);
let cookie = "";
async function request(method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const payload = await response.json();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${payload.code ?? ""}`);
  return {
    path,
    status: response.status,
    rowsRead: response.headers.get("X-D1-Rows-Read"),
    rowsWritten: response.headers.get("X-D1-Rows-Written"),
    returned: Array.isArray(payload.customers) ? payload.customers.length : Array.isArray(payload.sales) ? payload.sales.length : null
  };
}
await request("POST", "/api/auth/login", { username, password });
const probes = [
  await request("GET", "/api/customers?q=family&limit=25"),
  await request("GET", `/api/sales?shop=${encodeURIComponent(shop)}&q=family&limit=25`),
  await request("GET", `/api/sales?shop=${encodeURIComponent(shop)}&q=900&limit=25`)
];
console.log(JSON.stringify({ ok: true, allowedHost: url.host, probes, note: "Headers are authoritative only when the staging Worker runs with DEBUG_D1_META=1 and the caller is an authenticated admin." }, null, 2));
