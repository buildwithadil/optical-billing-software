// Assertions only: no screenshots, recordings, traces, or private browser state saved.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { base, fixture } from "./readiness-client.mjs";

const browser = await chromium.launch({ headless: true });
const results = [];
const qrDecode = process.env.READINESS_JSQR_MODULE ? (await import(pathToFileURL(process.env.READINESS_JSQR_MODULE))).default : null;
async function record(name, run) {
  try { await run(); results.push({ name, result: "PASS" }); }
  catch (error) { results.push({ name, result: "FAIL", detail: error.message.slice(0, 900) }); }
}
async function login(page) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Username").fill(fixture.username);
  await page.getByLabel("Password or PIN").fill(fixture.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "New sale", exact: true }).waitFor();
}
async function click(page, name) {
  const button = page.getByRole("button", { name, exact: true });
  const box = await button.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, `${name}: main action under 44px`);
  await button.click();
}
async function overflow(page, name) {
  await record(name, async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "Horizontal document overflow"));
}
for (const width of [360, 768, 1280]) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const consoleErrors = [], runtimeErrors = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
  await record(`${width}: login/home`, async () => { await login(page); });
  await overflow(page, `${width}: home overflow`);
  await record(`${width}: switcher`, async () => {
    await page.getByLabel("Change shop").selectOption(fixture.plain.id);
    assert.equal(await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith("optical-pos-active-shop:"))?.[1] ?? null), fixture.plain.id);
    await page.getByLabel("Change shop").selectOption(fixture.gst.id);
  });
  await record(`${width}: Lens sale, prescription, QR, balance`, async () => {
    await click(page, "New sale");
    await page.getByLabel("Search name or phone").fill(fixture.customer.name);
    await page.getByText(fixture.customer.name, { exact: true }).first().click();
    await click(page, "Continue");
    await page.getByRole("button", { name: "Lens", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add item" });
    await dialog.locator("label").filter({ hasText: "Item name" }).locator("input").fill(`Browser lens ${width}`);
    await dialog.locator("label").filter({ hasText: "Price" }).locator("input").fill("118");
    await dialog.locator("label").filter({ hasText: "GST" }).locator("input").fill("18");
    await dialog.getByRole("button", { name: "Add item", exact: true }).click();
    await click(page, "Continue");
    await page.getByRole("spinbutton", { name: "Right cylinder", exact: true }).fill("-0.5");
    await page.getByRole("spinbutton", { name: "Right axis", exact: true }).fill("90");
    await overflow(page, `${width}: prescription overflow`);
    await page.getByRole("button", { name: "Back", exact: true }).waitFor();
    await click(page, "Save prescription");
    await click(page, "Advance"); await page.getByLabel("Amount (₹)").fill("50"); await click(page, "UPI");
    const canvas = page.locator("canvas[aria-label^='UPI QR']"); await canvas.waitFor({ state: "visible" });
    assert.equal(await canvas.getAttribute("aria-label"), "UPI QR for ₹50.00 to Readiness Payee");
    if (qrDecode) {
      const pixels = await canvas.evaluate((node) => ({ data: Array.from(node.getContext("2d").getImageData(0, 0, node.width, node.height).data), width: node.width, height: node.height }));
      const decoded = qrDecode(Uint8ClampedArray.from(pixels.data), pixels.width, pixels.height);
      assert.ok(decoded, "QR must decode");
      const upi = new URL(decoded.data); assert.equal(upi.protocol, "upi:");
      assert.equal(upi.searchParams.get("am"), "50.00"); assert.equal(upi.searchParams.get("pn"), "Readiness Payee"); assert.equal(upi.searchParams.get("pa"), fixture.gst.upi_vpa);
    } else results.push({ name: `${width}: QR payload decoding`, result: "NOT TESTED" });
    await overflow(page, `${width}: payment overflow`);
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/sales") && response.request().method() === "POST");
    void saved.catch(() => undefined);
    await click(page, "Payment received"); const response = await saved; assert.equal(response.status(), 201);
    const sale = await response.json(); await page.waitForURL(/\/invoice\//);
    await page.emulateMedia({ media: "print" });
    await page.locator(".invoice-page").waitFor({ state: "visible" });
    const invoice = await page.locator(".invoice-page").innerText();
    for (const term of ["Tax Invoice", fixture.gst.gstin, "HSN", "Prescription"]) assert.ok(invoice.toLowerCase().includes(term.toLowerCase()), term);
    await page.emulateMedia({ media: "screen" });
    await page.goto(`${base}/sales/${sale.id}`);
    const payment = page.waitForResponse((res) => res.url().endsWith(`/sales/${sale.id}/payments`) && res.request().method() === "POST");
    void payment.catch(() => undefined);
    await click(page, "Record cash payment"); const paid = await payment; assert.equal(paid.status(), 201); assert.equal((await paid.json()).balance_paise, 0);
    await page.getByText("Paid", { exact: true }).waitFor();
    await overflow(page, `${width}: sale detail overflow`);
  });
  await record(`${width}: non-GST print content`, async () => {
    await page.goto(`${base}/invoice/${fixture.plainSale.id}`); await page.emulateMedia({ media: "print" });
    await page.locator(".invoice-page").waitFor({ state: "visible" });
    const text = await page.locator(".invoice-page").innerText(); assert.ok(text.includes(fixture.plainSale.invoice_no));
    assert.equal(/GST|HSN|Tax Invoice/i.test(text), false);
    await page.emulateMedia({ media: "screen" });
  });
  await record(`${width}: settings navigation`, async () => {
    await page.goto(`${base}/settings`);
    if (width < 768) {
      await page.getByRole("button", { name: "Shops", exact: true }).click();
      assert.equal(await page.getByRole("navigation", { name: "Settings sections" }).isVisible(), false);
      await click(page, "Back to settings");
      await page.waitForURL("**/settings");
      await page.getByRole("button", { name: "Shops", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Shops", exact: true }).count(), 1);
    } else {
      await page.waitForURL("**/settings/shops");
      for (const [tab, path] of [["Users", "users"], ["Categories", "categories"], ["Branding", "branding"], ["Data & audit", "data-audit"], ["Shops", "shops"]]) {
        await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: tab, exact: true }).click();
        await page.waitForURL(`**/settings/${path}`);
      }
    }
    await overflow(page, `${width}: settings overflow`);
  });
  if (width >= 768) await record(`${width}: sidebar persistence and default`, async () => {
    const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
    const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
    assert.equal(await (width === 768 ? expand : collapse).count(), 1);
    await (width === 768 ? expand : collapse).click(); await page.reload();
    await (width === 768 ? collapse : expand).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("optical-pos-sidebar-expanded")), width === 768 ? "1" : "0");
  });
  await record(`${width}: no JavaScript errors`, async () => assert.deepEqual(runtimeErrors, []));
  // The strict requested check includes even expected unauthenticated bootstrap probes.
  await record(`${width}: zero console errors (strict)`, async () => assert.deepEqual(consoleErrors, []));
  await context.close();
}
await browser.close();
if (process.env.READINESS_OUTPUT) await writeFile(process.env.READINESS_OUTPUT, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
if (results.some((result) => result.result === "FAIL")) process.exitCode = 1;
