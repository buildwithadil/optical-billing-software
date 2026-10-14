// Readiness probes; emits FAIL for confirmed defects without changing production.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import { api, base, fixture, loginApi } from "./readiness-client.mjs";
await loginApi();
const results = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(8000);
async function record(name, run) {
  try { await run(); results.push({ name, result: "PASS" }); }
  catch (error) { results.push({ name, result: "FAIL", detail: error.message.slice(0, 600) }); }
}
async function login(username, password) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Username").fill(username); await page.getByLabel("Password or PIN").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "New sale", exact: true }).waitFor();
}
await login(fixture.username, fixture.password);
await page.goto(`${base}/invoice/${fixture.plainSale.id}`);
await page.locator(".invoice-page").waitFor({ state: "visible" });
await record("same-user offline invoice uses its scoped cache", async () => {
  await page.context().setOffline(true);
  try {
    await page.goto(`${base}/invoice/${fixture.plainSale.id}`);
    await page.locator(".invoice-page").waitFor({ state: "visible" });
    assert.ok((await page.locator("body").innerText()).includes(fixture.plainSale.invoice_no));
  } finally {
    await page.context().setOffline(false);
  }
});
await page.goto(`${base}/settings/shops`);
await record("desktop GST and UPI fields visible without accordion", async () => {
  await page.getByRole("button", { name: fixture.gst.name, exact: true }).click();
  assert.equal(await page.getByLabel("GSTIN").isVisible(), true);
  assert.equal(await page.getByLabel("UPI ID").isVisible(), true);
});
await record("unsaved shop edits guarded on settings navigation", async () => {
  await page.getByLabel("Shop name", { exact: true }).fill("Unsaved test name");
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: "Users", exact: true }).click();
  await page.waitForTimeout(250);
  assert.equal(page.url().endsWith("/settings/shops"), true, "Navigation discarded draft without a prompt");
  await page.getByRole("heading", { name: "Discard changes?" }).waitFor();
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
});
await page.locator("aside button[aria-haspopup='menu']").click();
await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
await login(fixture.keeperUsername, fixture.keeperPassword);
for (const route of ["invoice", "sales"]) await record(`cached ${route} denied after admin logout and shopkeeper login`, async () => {
  const denied = page.waitForResponse((response) => response.url().endsWith(`/api/sales/${fixture.plainSale.id}`));
  await page.goto(`${base}/${route}/${fixture.plainSale.id}`);
  assert.equal((await denied).status(), 403);
  await page.waitForTimeout(300);
  const leaked = (await page.locator("body").innerText()).includes(fixture.plainSale.invoice_no);
  assert.equal(leaked, false, "403 received, but another shop's cached invoice is displayed");
});
await browser.close();

// Archive checks are isolated and restore every originally active shop afterward.
const active = (await api("GET", "/api/shops")).shops.filter((shop) => shop.active);
const a = await api("POST", "/api/shops", { name: "Race A", invoice_prefix: "RA", invoice_format: "{PREFIX}/{FY}/{SEQ4}" });
const b = await api("POST", "/api/shops", { name: "Race B", invoice_prefix: "RB", invoice_format: "{PREFIX}/{FY}/{SEQ4}" });
try {
  for (const shop of active) await api("PATCH", "/api/shops", { id: shop.id, active: false });
  await record("last-active-shop invariant under two concurrent archives", async () => {
    const responses = await Promise.allSettled([a, b].map((shop) => api("PATCH", "/api/shops", { id: shop.id, active: false })));
    const remaining = (await api("GET", "/api/shops")).shops.filter((shop) => shop.active).length;
    assert.equal(responses.filter((response) => response.status === "fulfilled").length, 1, "Both concurrent archive requests were accepted");
    assert.equal(responses.filter((response) => response.status === "rejected" && response.reason?.message?.includes("409 LAST_ACTIVE_SHOP")).length, 1, "The losing archive did not return LAST_ACTIVE_SHOP");
    assert.ok(remaining >= 1, `${responses.filter((response) => response.status === "fulfilled").length} archives accepted; ${remaining} active shops remain`);
  });
} finally {
  for (const shop of active) await api("PATCH", "/api/shops", { id: shop.id, active: true });
  for (const shop of [a, b]) await api("PATCH", "/api/shops", { id: shop.id, active: false });
}
if (process.env.READINESS_OUTPUT) await writeFile(process.env.READINESS_OUTPUT, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
if (results.some((row) => row.result === "FAIL")) process.exitCode = 1;
