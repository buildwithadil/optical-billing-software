import assert from "node:assert/strict";
import { api, base, loginApi } from "./readiness-client.mjs";
await loginApi();
const results = [];
async function check(name, action) {
  try { await action(); results.push({ name, result: "PASS" }); }
  catch (error) { results.push({ name, result: "FAIL", detail: error.message }); }
}
for (const path of ["/login", "/api/health", "/api/auth/me"]) await check(`security headers ${path}`, async () => {
  const response = await fetch(`${base}${path}`);
  for (const name of ["Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]) assert.ok(response.headers.get(name), `${path}: missing ${name}`);
});
for (const headers of [{}, { "Content-Type": "application/json" }, { "X-Requested-With": "XMLHttpRequest" }]) await check(`CSRF header case ${Object.keys(headers).join(",") || "none"}`, async () => {
  const response = await fetch(`${base}/api/auth/login`, { method: "POST", headers, body: "{}" });
  assert.equal(response.status, 403); assert.equal((await response.json()).code, "CSRF_CHECK_FAILED");
});
await check("malformed JSON is sanitized", async () => {
  const response = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" }, body: "{" });
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: "Invalid JSON body", code: "VALIDATION", fields: { body: "Enter a valid JSON body" } });
});
await check("SQL injection remains bound data", async () => {
  const result = await api("GET", "/api/customers?q=" + encodeURIComponent("' OR 1=1; --"));
  assert.equal(result.customers.length, 0);
  const category = await api("POST", "/api/categories", { name: "' ; DROP TABLE customers; --" });
  assert.equal(category.name, "' ; DROP TABLE customers; --");
  assert.ok(Array.isArray((await api("GET", "/api/customers")).customers));
});
console.log(JSON.stringify(results, null, 2));
if (results.some((result) => result.result === "FAIL")) process.exitCode = 1;
