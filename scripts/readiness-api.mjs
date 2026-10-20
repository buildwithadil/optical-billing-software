// Run only against an isolated DB freshly migrated and seeded with scripts/dev-only/seed.sql.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { permissionMatrix } from "./readiness-matrix.mjs";

const base = process.env.READINESS_URL ?? "http://127.0.0.1:8796";
const results = [];
const url = new URL(base);
assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "Use an isolated local DB, never production");
const reuseAdmin = Boolean(process.env.READINESS_EXISTING_ADMIN_USERNAME);
assert.equal(reuseAdmin, Boolean(process.env.READINESS_EXISTING_ADMIN_PASSWORD), "Supply both existing synthetic admin credentials or neither");
const credentials = { admin: reuseAdmin ? process.env.READINESS_EXISTING_ADMIN_PASSWORD : `A-${randomUUID()}`, keeper: `K-${randomUUID()}` };
const headers = { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" };
function client() {
  let cookie = "";
  return async (method, path, body) => {
    const response = await fetch(`${base}${path}`, { method, headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const payload = response.headers.get("content-type")?.includes("json") ? await response.json() : await response.text();
    return { status: response.status, body: payload, headers: response.headers };
  };
}
async function check(name, run) {
  try { await run(); results.push({ name, result: "PASS" }); }
  catch (error) { results.push({ name, result: "FAIL", detail: error.message }); }
}
async function expect(request, method, path, body, status) {
  const result = await request(method, path, body);
  assert.equal(result.status, status, `${method} ${path}: expected ${status}, actual ${result.status} (${result.body?.code ?? ""})`);
  return result.body;
}
const none = client(), admin = client(), keeper = client();
const setup = { username: reuseAdmin ? process.env.READINESS_EXISTING_ADMIN_USERNAME : "readiness-admin", name: "Readiness Admin", password: credentials.admin, setup_token: process.env.READINESS_SETUP_TOKEN };
if (!reuseAdmin) assert.ok(setup.setup_token, "READINESS_SETUP_TOKEN required");
if (reuseAdmin) await check("upgraded existing admin retained; setup stays closed", async () => {
  assert.equal((await none("GET", "/api/auth/setup")).body.open, false);
  await expect(none, "POST", "/api/auth/setup", setup, 404);
});
else await check("setup open, creates once, then closed", async () => {
  assert.equal((await none("GET", "/api/auth/setup")).body.open, true);
  await expect(none, "POST", "/api/auth/setup", setup, 201);
  await expect(none, "POST", "/api/auth/setup", setup, 404);
});
const auth = await admin("POST", "/api/auth/login", { username: setup.username, password: credentials.admin });
assert.equal(auth.status, 200, "Admin login is required for subsequent checks");
await check("cookie flags", async () => {
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) assert.ok(auth.headers.get("set-cookie").includes(flag), flag);
});
const shopInput = (name, prefix, gstin = null, inclusive = true) => ({ name, invoice_prefix: prefix, invoice_format: "{PREFIX}/{FY}/{SEQ4}", gstin, tax_inclusive: inclusive, state_code: "27", phone: "9000000001", phone2: "9000000002", upi_vpa: "readiness@upi", upi_payee_name: "Readiness Payee" });
const gst = await expect(admin, "POST", "/api/shops", shopInput("Readiness Tax", "RT", "27ABCDE1234F1Z5"), 201);
const plain = await expect(admin, "POST", "/api/shops", shopInput("Readiness Plain", "RP"), 201);
const user = await expect(admin, "POST", "/api/users", { username: "readiness-keeper", name: "Readiness Keeper", password: credentials.keeper, role: "shopkeeper", shop_ids: [gst.id] }, 201);
await expect(keeper, "POST", "/api/auth/login", { username: user.username, password: credentials.keeper }, 200);
await check("shopkeeper assigned to exactly one shop", async () => assert.deepEqual((await keeper("GET", "/api/auth/me")).body.shops.map((shop) => shop.id), [gst.id]));
const category = await expect(keeper, "POST", "/api/categories", { name: "Readiness category" }, 201);
await check("keeper category create/rename allowed; hide/reorder denied; admin deactivates", async () => {
  const renamed = await expect(keeper, "PATCH", "/api/categories", { id: category.id, name: "Readiness updated" }, 200);
  assert.equal(renamed.name, "Readiness updated");
  category.name = renamed.name;
  for (const patch of [{ active: false }, { sort_order: 99 }]) await expect(keeper, "PATCH", "/api/categories", { id: category.id, ...patch }, 403);
  assert.ok((await keeper("GET", "/api/categories")).body.categories.some((value) => value.id === category.id && value.active));
  await expect(admin, "PATCH", "/api/categories", { id: category.id, active: false }, 200);
  assert.ok(!(await keeper("GET", "/api/categories")).body.categories.some((value) => value.id === category.id));
  assert.ok((await admin("GET", "/api/categories?include_inactive=1")).body.categories.some((value) => value.id === category.id && !value.active));
  await expect(admin, "PATCH", "/api/categories", { id: category.id, active: true }, 200);
});
const lens = await expect(keeper, "POST", "/api/lens-names", { name: "Readiness lens" }, 201);
await check("lens endpoint keeper create/rename; hide/reorder admin-only", async () => {
  const renamed = await expect(keeper, "PATCH", "/api/lens-names", { id: lens.id, name: "Readiness clear lens" }, 200);
  assert.equal(renamed.name, "Readiness clear lens");
  lens.name = renamed.name;
  for (const patch of [{ active: false }, { sort_order: 99 }]) await expect(keeper, "PATCH", "/api/lens-names", { id: lens.id, ...patch }, 403);
  assert.ok((await expect(keeper, "GET", "/api/lens-names", undefined, 200)).lens_names.some((value) => value.id === lens.id && value.active));
  await expect(admin, "PATCH", "/api/lens-names", { id: lens.id, active: false, sort_order: 7 }, 200);
  assert.ok(!(await expect(keeper, "GET", "/api/lens-names", undefined, 200)).lens_names.some((value) => value.id === lens.id));
  assert.ok((await expect(admin, "GET", "/api/lens-names?include_inactive=1", undefined, 200)).lens_names.some((value) => value.id === lens.id && !value.active && value.sort_order === 7));
  await expect(admin, "PATCH", "/api/lens-names", { id: lens.id, active: true }, 200);
});
const unusedCategory = await expect(admin, "POST", "/api/categories", { name: "Readiness unused category" }, 201);
const unusedLens = await expect(admin, "POST", "/api/lens-names", { name: "Readiness unused lens" }, 201);
await check("unused catalog rows are permanently removed", async () => {
  assert.equal((await expect(admin, "DELETE", `/api/categories/${unusedCategory.id}`, undefined, 200)).outcome, "deleted");
  assert.equal((await expect(admin, "DELETE", `/api/lens-names/${unusedLens.id}`, undefined, 200)).outcome, "deleted");
  assert.ok(!(await expect(admin, "GET", "/api/categories?include_inactive=1", undefined, 200)).categories.some((value) => value.id === unusedCategory.id));
  assert.ok(!(await expect(admin, "GET", "/api/lens-names?include_inactive=1", undefined, 200)).lens_names.some((value) => value.id === unusedLens.id));
});
const customer = await expect(admin, "POST", "/api/customers", { name: "Readiness Customer", phone: "9000000099" }, 201);
await check("minimal customer and shared phone", async () => {
  const other = await expect(keeper, "POST", "/api/customers", { name: "Readiness Family", phone: customer.phone }, 201);
  assert.notEqual(customer.id, other.id);
});
const rx = { rx_date: new Date().toISOString().slice(0, 10), r_sph: 1.25, r_cyl: -0.5, r_axis: 90, r_add: 0, l_sph: 0, l_cyl: 0, l_add: 0 };
await check("CYL without AXIS rejected", async () => { await expect(admin, "POST", `/api/customers/${customer.id}/prescriptions`, { ...rx, r_axis: null }, 422); });
const prescription = await expect(admin, "POST", `/api/customers/${customer.id}/prescriptions`, rx, 201);
const makeSale = (shop, extra = {}) => ({ id: randomUUID(), shop_id: shop.id, customer_id: customer.id, items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000, ...(shop.gstin ? { gst_rate_bp: 1800 } : {}) }], discount: { type: "amount", amount_paise: 0 }, ...extra });
const brandImage = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const brandLogo = await expect(admin, "POST", "/api/brand-logos", { name: "Readiness Brand", data_url: brandImage, sort_order: 10, active: true }, 201);
const earlierBrandLogo = await expect(admin, "POST", "/api/brand-logos", { name: "Readiness Earlier Brand", data_url: brandImage, sort_order: 5, active: true }, 201);
const unusedBrandLogo = await expect(admin, "POST", "/api/brand-logos", { name: "Readiness Unused Brand", data_url: brandImage, sort_order: 15, active: true }, 201);
await check("unused brand logo is permanently removed", async () => {
  assert.equal((await expect(admin, "DELETE", `/api/brand-logos/${unusedBrandLogo.id}`, undefined, 200)).outcome, "deleted");
  assert.ok(!(await expect(admin, "GET", "/api/brand-logos", undefined, 200)).brand_logos.some((logo) => logo.id === unusedBrandLogo.id));
});
await check("brand logo limit is seven active logos", async () => {
  for (let index = 0; index < 5; index += 1) await expect(admin, "POST", "/api/brand-logos", { name: `Readiness Extra ${index}`, data_url: brandImage, sort_order: 20 + index, active: true }, 201);
  await expect(admin, "POST", "/api/brand-logos", { name: "Readiness Eighth", data_url: brandImage, sort_order: 99, active: true }, 409);
  assert.equal((await expect(admin, "GET", "/api/brand-logos", undefined, 200)).brand_logos.filter((logo) => logo.active).length, 7);
});
await check("brand logo list is ordered and explicit IDs are validated", async () => {
  const listed = await expect(admin, "GET", "/api/brand-logos", undefined, 200);
   assert.deepEqual(listed.brand_logos.filter((logo) => logo.active).map((logo) => logo.id).slice(0, 2), [earlierBrandLogo.id, brandLogo.id]);
  await expect(admin, "POST", "/api/sales", makeSale(gst, { logo_ids: [randomUUID()] }), 422);
});
const deliveryDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
await check("strict names and invoice prefixes reject invalid input with 422", async () => {
  await expect(admin, "POST", "/api/shops", shopInput("Readiness Shop 5", "RS"), 422);
  await expect(admin, "POST", "/api/shops", shopInput("Readiness Invalid", "R-"), 422);
  await expect(admin, "POST", "/api/customers", { name: "Customer 5", phone: customer.phone }, 422);
  await expect(admin, "PATCH", "/api/users", { id: user.id, name: "Keeper 5" }, 422);
  await expect(admin, "POST", `/api/customers/${customer.id}/prescriptions`, { ...rx, doctor_name: "Doctor 5" }, 422);
});
await check("sale item contract rejects removed name and HSN fields with 422", async () => {
  for (const removed of [{ name: "Legacy item" }, { hsn: "9003" }]) {
    const input = makeSale(gst);
    input.items[0] = { ...input.items[0], ...removed };
    await expect(admin, "POST", "/api/sales", input, 422);
  }
});
const inclusiveInput = makeSale(gst, { items: [{ category_id: category.id, category_name: "Lens", lens_name: lens.name, qty: 1, unit_price_paise: 11800, gst_rate_bp: 1800 }], prescription_id: prescription.id, delivery_date: deliveryDate, first_payment: { id: randomUUID(), method: "upi", amount_paise: 2000 } });
const inclusive = await expect(admin, "POST", "/api/sales", inclusiveInput, 201);
await check("inclusive GST, typed rate, Lens prescription, advance", async () => {
  assert.equal(inclusive.taxable_paise, 10000); assert.equal(inclusive.cgst_paise + inclusive.sgst_paise, 1800); assert.equal(inclusive.paid_paise, 2000); assert.equal(inclusive.payments[0].kind, "advance");
  assert.equal(inclusive.items[0].lens_name, lens.name);
  assert.equal(inclusive.delivery_date, deliveryDate);
   assert.equal(inclusive.logo_ids.length, 7); assert.deepEqual(inclusive.logo_ids.slice(0, 2), [earlierBrandLogo.id, brandLogo.id]);
  assert.equal((await expect(admin, "GET", `/api/sales/${inclusive.id}`, undefined, 200)).items[0].lens_name, lens.name);
});
await expect(admin, "PATCH", "/api/shops", { id: gst.id, tax_inclusive: false }, 200);
const exclusive = await expect(admin, "POST", "/api/sales", makeSale(gst, { logo_ids: [brandLogo.id, earlierBrandLogo.id], discount: { type: "percent", percent_bp: 1000 } }), 201);
await check("exclusive GST with percent discount", async () => {
  assert.equal(exclusive.tax_inclusive, false); assert.equal(exclusive.discount_paise, 1000); assert.equal(exclusive.taxable_paise, 9000); assert.equal(exclusive.cgst_paise + exclusive.sgst_paise, 1620); assert.equal(exclusive.total_paise, 10600);
  assert.deepEqual(exclusive.logo_ids, [brandLogo.id, earlierBrandLogo.id]);
});
await check("referenced catalog and brand rows hide and preserve snapshots", async () => {
  assert.equal((await expect(admin, "DELETE", `/api/categories/${category.id}`, undefined, 200)).outcome, "hidden");
  assert.equal((await expect(admin, "DELETE", `/api/lens-names/${lens.id}`, undefined, 200)).outcome, "hidden");
  assert.equal((await expect(admin, "DELETE", `/api/brand-logos/${brandLogo.id}`, undefined, 200)).outcome, "hidden");
  const retained = await expect(admin, "GET", `/api/sales/${inclusive.id}`, undefined, 200);
  assert.equal(retained.items[0].category_name, "Readiness updated");
  assert.equal(retained.items[0].lens_name, "Readiness clear lens");
  assert.ok(retained.logo_ids.includes(brandLogo.id));
  assert.ok((await expect(admin, "GET", "/api/categories?include_inactive=1", undefined, 200)).categories.some((value) => value.id === category.id && !value.active));
  assert.ok((await expect(admin, "GET", "/api/lens-names?include_inactive=1", undefined, 200)).lens_names.some((value) => value.id === lens.id && !value.active));
  // Restore the disposable fixture for the following browser/PDF assertions;
  // the hide outcome and preserved snapshot were already verified above.
  await expect(admin, "PATCH", "/api/categories", { id: category.id, active: true }, 200);
  await expect(admin, "PATCH", "/api/lens-names", { id: lens.id, active: true }, 200);
  await expect(admin, "PATCH", "/api/brand-logos", { id: brandLogo.id, active: true }, 200);
});
const plainSale = await expect(admin, "POST", "/api/sales", makeSale(plain, { logo_ids: [], discount: { type: "amount", amount_paise: 123 } }), 201);
await check("non-GST request omits tax fields; server zeros tax", async () => {
  assert.equal(plainSale.prescription_id, null);
  assert.equal(plainSale.gst_applied, false); assert.equal(plainSale.cgst_paise + plainSale.sgst_paise + plainSale.igst_paise, 0); assert.equal(Object.hasOwn(plainSale.items[0], "hsn"), false); assert.equal(plainSale.items[0].gst_rate_bp, 0);
  assert.deepEqual(plainSale.logo_ids, []);
});
await check("duplicate sale id returns one sale and no invoice gap", async () => {
  const duplicate = await expect(admin, "POST", "/api/sales", inclusiveInput, 200);
  assert.equal(duplicate.invoice_no, inclusive.invoice_no);
  assert.equal((await admin("GET", `/api/sales?shop=${gst.id}`)).body.sales.filter((sale) => sale.id === inclusive.id).length, 1);
  assert.equal(inclusive.seq, 1); assert.equal(exclusive.seq, 2); assert.equal(plainSale.seq, 1);
});
await check("advance then balance, payment retry, overpayment rejected", async () => {
  const payment = { id: randomUUID(), method: "cash", amount_paise: 9800 };
  assert.equal((await expect(keeper, "POST", `/api/sales/${inclusive.id}/payments`, payment, 201)).balance_paise, 0);
  assert.equal((await expect(keeper, "POST", `/api/sales/${inclusive.id}/payments`, payment, 200)).payments.length, 2);
  await expect(keeper, "POST", `/api/sales/${inclusive.id}/payments`, { ...payment, id: randomUUID(), amount_paise: 1 }, 422);
});
await check("cancel and refund admin-only", async () => {
  const refund = { id: randomUUID(), method: "cash", amount_paise: 100, note: "Readiness refund" };
  await expect(keeper, "POST", `/api/sales/${inclusive.id}/refund`, refund, 403);
  await expect(keeper, "POST", `/api/sales/${exclusive.id}/cancel`, { reason: "test" }, 403);
  for (const note of [undefined, "ab"]) await expect(admin, "POST", `/api/sales/${inclusive.id}/refund`, { ...refund, note }, 422);
  await expect(admin, "POST", `/api/sales/${inclusive.id}/refund`, refund, 201);
  await expect(admin, "POST", `/api/sales/${exclusive.id}/cancel`, { reason: "test" }, 200);
});
await check("IDOR sale read/list/create/payment/report denied", async () => {
  await expect(keeper, "GET", `/api/sales/${plainSale.id}`, undefined, 403);
  await expect(keeper, "GET", `/api/sales?shop=${plain.id}`, undefined, 403);
  await expect(keeper, "POST", "/api/sales", makeSale(plain), 403);
  await expect(keeper, "POST", `/api/sales/${plainSale.id}/payments`, { id: randomUUID(), method: "cash", amount_paise: 1 }, 403);
  for (const route of ["today", "day", "dues"]) await expect(keeper, "GET", `/api/reports/${route}?shop=${plain.id}`, undefined, 403);
  const history = await expect(keeper, "GET", `/api/customers/${customer.id}`, undefined, 200);
  assert.ok(history.sales.every((sale) => sale.shop_id === gst.id));
});
await check("report payment sums and per-shop invoice counters", async () => {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const report = await expect(admin, "GET", `/api/reports/day?date=${date}&shop=${gst.id}`, undefined, 200);
  const row = report.shops.find((value) => value.shop_id === gst.id);
  assert.equal(row.cash_received_paise, 9800); assert.equal(row.upi_received_paise, 2000); assert.equal(row.refunds_paise, 100);
  assert.equal(inclusive.invoice_no.endsWith("0001"), true); assert.equal(exclusive.invoice_no.endsWith("0002"), true); assert.equal(plainSale.invoice_no.endsWith("0001"), true);
});
const matrix = await permissionMatrix({ clients: { none, shopkeeper: keeper, admin }, gst, plain, user, customer, sale: inclusive, category, lens, brandLogo });
// Matrix checks intentionally exercise the hide path. Leave the disposable
// fixture usable by the browser/offline checks that follow.
await expect(admin, "PATCH", "/api/categories", { id: category.id, active: true }, 200);
await expect(admin, "PATCH", "/api/lens-names", { id: lens.id, active: true }, 200);
await expect(admin, "PATCH", "/api/brand-logos", { id: brandLogo.id, active: true }, 200);
await check("every mounted route permission matrix", async () => assert.deepEqual(matrix.filter((row) => row.expected !== row.actual), []));
await check("export whitelist and shop-delete rules", async () => {
  await expect(admin, "GET", "/api/export/customers.csv", undefined, 200);
  await expect(keeper, "GET", "/api/export/customers.csv", undefined, 403);
  await expect(admin, "GET", "/api/export/users.csv", undefined, 404);
  const hasSales = await expect(admin, "DELETE", `/api/shops/${plain.id}`, undefined, 409);
  assert.equal(hasSales.code, "SHOP_HAS_SALES");
  const empty = await expect(admin, "POST", "/api/shops", shopInput("Readiness Empty", "RE"), 201);
  await expect(keeper, "DELETE", `/api/shops/${empty.id}`, undefined, 403);
  await expect(admin, "DELETE", `/api/shops/${empty.id}`, undefined, 200);
  assert.ok(!(await expect(admin, "GET", "/api/shops", undefined, 200)).shops.some((shop) => shop.id === empty.id));
  const last = await expect(admin, "POST", "/api/shops", shopInput("Readiness Last", "RL"), 201);
  for (const shop of (await expect(admin, "GET", "/api/shops", undefined, 200)).shops) {
    if (shop.id !== last.id && shop.active) await expect(admin, "PATCH", "/api/shops", { id: shop.id, active: false }, 200);
  }
  const lastResult = await expect(admin, "DELETE", `/api/shops/${last.id}`, undefined, 409);
  assert.equal(lastResult.code, "LAST_ACTIVE_SHOP");
  await expect(admin, "PATCH", "/api/shops", { id: last.id, active: false }, 409);
  assert.equal((await expect(keeper, "GET", "/api/auth/me", undefined, 200)).shops.length, 0);
  await expect(admin, "PATCH", "/api/shops", { id: gst.id, active: true, tax_inclusive: true }, 200);
  await expect(admin, "PATCH", "/api/shops", { id: plain.id, active: true }, 200);
  assert.deepEqual((await expect(keeper, "GET", "/api/auth/me", undefined, 200)).shops.map((shop) => shop.id), [gst.id]);
  assert.equal((await expect(admin, "GET", `/api/sales/${plainSale.id}`, undefined, 200)).invoice_no, plainSale.invoice_no);
});
await check("change/reset passwords require matching confirm_password and retain role policy", async () => {
  const changed = `Changed-${randomUUID()}`;
  for (const confirm_password of [undefined, "mismatched"]) await expect(keeper, "POST", "/api/auth/change-password", { current_password: credentials.keeper, new_password: changed, confirm_password }, 422);
  await expect(keeper, "POST", "/api/auth/change-password", { current_password: credentials.keeper, new_password: changed, confirm_password: changed }, 200);
  await expect(keeper, "POST", "/api/auth/login", { username: user.username, password: changed }, 200);
  for (const confirm_password of [undefined, "mismatched"]) await expect(admin, "POST", `/api/users/${user.id}/reset-password`, { password: credentials.keeper, confirm_password }, 422);
  await expect(admin, "POST", `/api/users/${user.id}/reset-password`, { password: "12345", confirm_password: "12345" }, 422);
  await expect(admin, "POST", `/api/users/${user.id}/reset-password`, { password: credentials.keeper, confirm_password: credentials.keeper }, 200);
  await expect(keeper, "GET", "/api/auth/me", undefined, 401);
  await expect(keeper, "POST", "/api/auth/login", { username: user.username, password: credentials.keeper }, 200);
});
// The cap has been tested above. Reserve one slot for independent UI removal tests;
// this hides only a generated fixture logo and never changes its issued invoices.
const extraForPolish = (await expect(admin, "GET", "/api/brand-logos", undefined, 200)).brand_logos.find((logo) => logo.name === "Readiness Extra 4");
if (extraForPolish) await expect(admin, "PATCH", "/api/brand-logos", { id: extraForPolish.id, active: false }, 200);
if (process.env.READINESS_FIXTURE) await writeFile(process.env.READINESS_FIXTURE, JSON.stringify({ base, username: setup.username, password: credentials.admin, keeperUsername: user.username, keeperPassword: credentials.keeper, gst, plain, customer, prescription, plainSale, lens, brandLogo, earlierBrandLogo, deliveryDate }), { mode: 0o600 });
await check("login lockout after five failures", async () => {
  const lock = client();
  for (let index = 0; index < 5; index += 1) await expect(lock, "POST", "/api/auth/login", { username: `lock-${randomUUID()}`, password: "wrong" }, 401);
  await expect(lock, "POST", "/api/auth/login", { username: `lock-${randomUUID()}`, password: "wrong" }, 429);
});
for (const [role, request] of Object.entries({ none, shopkeeper: keeper, admin })) {
  const response = await request("POST", "/api/auth/logout", {});
  matrix.push({ route: "POST /api/auth/logout", role, expected: 200, actual: response.status });
}
const ok = results.every((value) => value.result === "PASS") && matrix.every((row) => row.expected === row.actual);
if (process.env.READINESS_OUTPUT) await writeFile(process.env.READINESS_OUTPUT, JSON.stringify({ ok, results, matrix }, null, 2));
console.log(JSON.stringify({ ok, results, matrixChecks: matrix.length }, null, 2));
if (!ok) process.exitCode = 1;
