import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const fixture = JSON.parse(await readFile(process.env.READINESS_FIXTURE, "utf8"));
const base = process.env.READINESS_URL;
let cookie = "";
const failures = [];
async function request(method, path, body) {
  const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const next = response.headers.get("set-cookie"); if (next) cookie = next.split(";")[0];
  const payload = await response.json();
  return { status: response.status, payload };
}
async function expect422(method, path, body, label) {
  const result = await request(method, path, body);
  if (result.status !== 422) failures.push(`${label}: expected 422, got ${result.status} ${result.payload.code ?? ""}`);
  else if (!result.payload.fields || !Object.keys(result.payload.fields).length) failures.push(`${label}: 422 without field errors`);
}
async function expectError(method, path, body, label, { status, code, fields = false }) {
  const result = await request(method, path, body);
  if (result.status !== status) failures.push(`${label}: expected ${status}, got ${result.status} ${result.payload.code ?? ""}`);
  if (code && result.payload.code !== code) failures.push(`${label}: expected code ${code}, got ${result.payload.code ?? ""}`);
  if (fields && (!result.payload.fields || !Object.keys(result.payload.fields).length)) {
    failures.push(`${label}: ${status} without field errors`);
  }
}
async function expectPass(method, path, body, label) {
  const result = await request(method, path, body);
  assert.ok(result.status >= 200 && result.status < 300, `${label}: ${result.status}`);
  return result.payload;
}

const login = await request("POST", "/api/auth/login", { username: fixture.username, password: fixture.password });
assert.equal(login.status, 200, "validation admin login");
const validCustomer = await expectPass("POST", "/api/customers", { name: "Validation Customer", phone: "9000000011" }, "valid customer");
const validSale = { id: randomUUID(), shop_id: fixture.gst.id, customer_id: validCustomer.id, items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000, gst_rate_bp: 1800 }], discount: { type: "amount", amount_paise: 0 } };

for (const [index, phone] of ["123456", "abcdefghij", "91234567890", "+919000000099", "5000000000"].entries()) {
  await expect422("POST", "/api/customers", { name: `Invalid phone ${index}`, phone }, `phone ${phone}`);
}
await expect422("POST", "/api/customers", { name: "Future DOB", phone: "9000000012", dob: "2099-01-01" }, "future DOB");
await expect422("POST", "/api/customers", { name: "", phone: "9000000013" }, "empty customer name");
await expect422("POST", "/api/customers", { name: "x".repeat(61), phone: "9000000014" }, "over-length customer name");
await expect422("PATCH", `/api/customers/${fixture.customer.id}`, { name: "x".repeat(61) }, "over-length customer edit");

const shopBase = { name: "Validation Shop", invoice_prefix: "VS", invoice_format: "{PREFIX}/{FY}/{SEQ4}" };
await expect422("POST", "/api/shops", { ...shopBase, gstin: "bad" }, "bad GSTIN");
await expect422("POST", "/api/shops", { ...shopBase, pincode: "123" }, "bad pincode");
await expect422("POST", "/api/shops", { ...shopBase, upi_vpa: "not-an-upi" }, "bad UPI id");
await expect422("PATCH", "/api/shops", { id: fixture.gst.id, invoice_prefix: "!" }, "bad shop edit");

await expect422("POST", "/api/users", { username: `validation-${randomUUID().slice(0, 8)}`, name: "Validation User", password: "1234567890", role: "owner", shop_ids: [] }, "wrong user role");
await expectError("POST", "/api/users", { username: `validation-${randomUUID().slice(0, 8)}`, name: "Validation User", password: "1234567890", role: "shopkeeper", shop_ids: [randomUUID()] }, "wrong shop id", { status: 422, code: "INVALID_SHOP_ASSIGNMENT" });
await expect422("PATCH", "/api/users", { id: fixture.customer.id, role: "owner" }, "wrong edit role");

await expect422("POST", "/api/categories", { name: "" }, "empty category name");
await expect422("PATCH", "/api/categories", { id: randomUUID(), name: "" }, "empty category edit");
await expect422("POST", "/api/lens-names", { name: "x".repeat(41) }, "over-length lens name");
await expect422("PATCH", "/api/lens-names", { id: randomUUID(), name: "" }, "empty lens edit");

await expectPass("POST", "/api/customers", { name: "Prescription Owner", phone: "9000000015" }, "prescription owner baseline");
const invalidRx = { rx_date: "2099-01-01", r_sph: 99, r_cyl: 0, r_axis: null, r_add: 0, l_sph: 0, l_cyl: 0, l_axis: null, l_add: 0 };
await expect422("POST", `/api/customers/${fixture.customer.id}/prescriptions`, invalidRx, "invalid prescription");

for (const [label, patch] of [["negative money", { items: [{ category_name: "Frame", qty: 1, unit_price_paise: -1, gst_rate_bp: 1800 }] }], ["huge money", { items: [{ category_name: "Frame", qty: 1, unit_price_paise: 100000000000, gst_rate_bp: 1800 }] }], ["qty zero", { items: [{ category_name: "Frame", qty: 0, unit_price_paise: 10000, gst_rate_bp: 1800 }] }], ["qty one hundred", { items: [{ category_name: "Frame", qty: 100, unit_price_paise: 10000, gst_rate_bp: 1800 }] }], ["discount over subtotal", { discount: { type: "amount", amount_paise: 10001 } }]]) {
  await expect422("POST", "/api/sales", { ...validSale, id: randomUUID(), ...patch }, label);
}
await expectError("POST", "/api/sales", { ...validSale, id: randomUUID(), shop_id: randomUUID() }, "wrong sale shop id", { status: 404, code: "SHOP_NOT_FOUND" });
await expect422("POST", `/api/sales/${fixture.plainSale.id}/payments`, { id: randomUUID(), method: "cash", amount_paise: -1 }, "negative payment");
await expect422("POST", `/api/sales/${fixture.plainSale.id}/cancel`, { reason: "" }, "empty cancel reason");
await expect422("POST", `/api/sales/${fixture.plainSale.id}/refund`, { id: randomUUID(), method: "cash", amount_paise: -1, note: "Refund" }, "negative refund");

await expect422("PUT", "/api/settings/theme", { appName: "", accent: "bad", radius: "bad", font: "bad", defaultMode: "bad", logoDataUrl: null }, "invalid theme");
await expect422("POST", "/api/brand-logos", { name: "x", data_url: "not-a-data-url", sort_order: 0, active: true }, "invalid brand logo");

const ok = failures.length === 0;
console.log(JSON.stringify({ ok, invalidCases: 32, validCreate: true, contractAssertions: ok, failures }, null, 2));
if (!ok) process.exitCode = 1;
