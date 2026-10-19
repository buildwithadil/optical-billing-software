// Local-only assertions. No screenshots, image/PDF files, traces, or browser-state files.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { base, fixture, api, loginApi } from "./readiness-client.mjs";
import { pngNear } from "./measure-logo-snapshot.mjs";

assert.ok(process.env.READINESS_PDFJS_MODULE, "Supply a local pdfjs-dist legacy/build/pdf.mjs parser");
const pdfjs = await import(pathToFileURL(process.env.READINESS_PDFJS_MODULE));
await loginApi();
const suffix = randomUUID().replace(/[^a-z]/gu, "");
const shop = await api("POST", "/api/shops", { name: `Logo Browser Probe ${suffix}`, invoice_prefix: "LBP", invoice_format: "{PREFIX}/{FY}/{SEQ4}" });
const customer = await api("POST", "/api/customers", { name: "Logo Browser Customer", phone: "9000000078" });
const cases = [];
async function saleWithLogo(label, dataUrl) {
  await api("PATCH", "/api/shops", { id: shop.id, logo_data_url: dataUrl });
  const sale = await api("POST", "/api/sales", {
    id: randomUUID(), shop_id: shop.id, customer_id: customer.id, logo_ids: [],
    items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000 }], discount: { type: "amount", amount_paise: 0 }
  });
  assert.equal(sale.shop_logo_data_url, dataUrl);
  assert.equal(Object.hasOwn(sale.shop_snapshot, "logo_data_url"), false);
  assert.ok(sale.shop_snapshot.logo_asset_id);
  cases.push({ label, sale, expected: dataUrl });
}
for (const size of [40, 150]) await saleWithLogo(`${size}KiB PNG`, `data:image/png;base64,${pngNear(size * 1024).toString("base64")}`);
if (process.env.READINESS_LEGACY_SALE_ID) {
  const sale = await api("GET", `/api/sales/${process.env.READINESS_LEGACY_SALE_ID}`);
  assert.ok(sale.shop_snapshot.logo_data_url?.startsWith("data:image/"));
  assert.equal(sale.shop_logo_data_url, sale.shop_snapshot.logo_data_url);
  cases.push({ label: "pre-0007 embedded PNG", sale, expected: sale.shop_snapshot.logo_data_url });
}
const browser = await chromium.launch({ headless: true });
const evidence = [];
async function login(page) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Username").fill(fixture.username);
  await page.getByLabel("Password or PIN").fill(fixture.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "New sale", exact: true }).waitFor();
}
async function imageMatches(page, expected) {
  const logo = page.locator(".invoice-logo");
  await logo.waitFor();
  assert.equal(await logo.getAttribute("src"), expected);
  assert.equal(await logo.evaluate(async (image) => { await image.decode(); return image.naturalWidth > 0; }), true);
}
async function inspectPdf(buffer) {
  assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, disableFontFace: true }).promise;
  try {
    assert.equal(pdf.numPages, 1);
    const page = await pdf.getPage(1);
    assert.ok(Math.abs(page.view[2] - 360) < 1 && Math.abs(page.view[3] - 504) < 1);
    const operations = await page.getOperatorList();
    assert.ok(operations.fnArray.some((op) => [pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject].includes(op)), "PDF must actually paint the shop image");
    return { bytes: buffer.length, pages: pdf.numPages, imagePainted: true };
  } finally { await pdf.destroy(); }
}

try {
  const settings = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  settings.setDefaultTimeout(12000);
  await login(settings);
  await settings.goto(`${base}/settings/shops`);
  await settings.getByRole("button", { name: shop.name, exact: true }).click();
  await settings.getByAltText("Selected logo").waitFor();
  assert.equal(await settings.getByAltText("Selected logo").getAttribute("src"), cases[1].expected);
  const patches = [];
  settings.on("request", (request) => { if (request.method() === "PATCH" && request.url().endsWith("/api/shops")) patches.push(request.postDataJSON()); });
  await settings.getByLabel("Legal name", { exact: true }).fill("Logo Probe Legal");
  await settings.getByRole("button", { name: "Save shop", exact: true }).click();
  await settings.getByRole("status").filter({ hasText: "Shop settings saved" }).waitFor();
  assert.equal(patches.length, 1);
  assert.equal(Object.hasOwn(patches[0], "logo_data_url"), false);
  await settings.reload();
  await settings.getByRole("button", { name: shop.name, exact: true }).click();
  await settings.getByAltText("Selected logo").waitFor();
  const picker = settings.locator('input[type="file"]');
  await picker.setInputFiles({ name: "invalid.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
  await settings.getByRole("alert").filter({ hasText: "Choose a PNG, JPEG, or WebP image" }).waitFor();
  await settings.getByRole("status").filter({ hasText: "Choose a PNG, JPEG, or WebP image" }).waitFor();
  assert.equal(await settings.getByAltText("Selected logo").getAttribute("src"), cases[1].expected);
  // Generate a real wide transparent image in memory, then exercise the actual file picker.
  const transparent = await settings.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 600; canvas.height = 200;
    const context = canvas.getContext("2d"); context.fillStyle = "#146eb4"; context.font = "bold 80px sans-serif";
    context.fillText("OPTICS", 30, 120); return canvas.toDataURL("image/png").split(",")[1];
  });
  await picker.setInputFiles({ name: "transparent.png", mimeType: "image/png", buffer: Buffer.from(transparent, "base64") });
  await settings.waitForFunction(() => {
    const image = document.querySelector('img[alt="Selected logo"]'); return image?.naturalWidth === 300;
  });
  const resized = await settings.getByAltText("Selected logo").getAttribute("src");
  assert.ok(Buffer.from(resized.split(",")[1], "base64").length < 40 * 1024);
  assert.equal(await settings.getByAltText("Selected logo").evaluate((image) => {
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d"); context.drawImage(image, 0, 0);
    return image.naturalHeight === 100 && context.getImageData(0, 0, 1, 1).data[3] === 0;
  }), true);
  await settings.getByRole("button", { name: "Save shop", exact: true }).click();
  await settings.getByRole("status").filter({ hasText: "Shop settings saved" }).waitFor();
  assert.equal(patches.at(-1).logo_data_url, resized);
  await saleWithLogo("resized transparent PNG/WebP", resized);
  evidence.push({ settingsDetailHydrated: true, unrelatedEditPreservedLogo: true, invalidUploadToastAndInline: true, resize: "600x200 to 300x100", transparencyPreserved: true, under40KiB: true });
  await settings.close();
  // Clearing the live logo must not affect any saved invoice below.
  await api("PATCH", "/api/shops", { id: shop.id, logo_data_url: null });

  for (const width of [360, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.addInitScript(() => { Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false }); });
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    await login(page);
    for (const entry of cases) {
      await page.goto(`${base}/invoice/${entry.sale.id}`);
      await imageMatches(page, entry.expected);
      const cached = await page.evaluate((id) => Object.entries(localStorage)
        .filter(([key]) => key.startsWith("optical-pos-sale-v2:"))
        .map(([, value]) => JSON.parse(value)).find((sale) => sale.id === id), entry.sale.id);
      assert.equal(cached.shop_logo_data_url, entry.expected);
      const printPdf = await inspectPdf(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Share invoice", exact: true }).click();
      const download = await downloadPromise, stream = await download.createReadStream(), chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const sharePdf = await inspectPdf(Buffer.concat(chunks));
      await download.delete();
      // Ensure the lazy PDF bundle is cached before disconnecting.
      await page.evaluate(() => navigator.serviceWorker.ready);
      if (entry.label === "pre-0007 embedded PNG") {
        // Simulate the payload shape cached before the new resolved field existed.
        await page.evaluate((id) => {
          for (const [key, value] of Object.entries(localStorage)) {
            if (!key.startsWith("optical-pos-sale-v2:")) continue;
            const sale = JSON.parse(value);
            if (sale.id === id) { delete sale.shop_logo_data_url; localStorage.setItem(key, JSON.stringify(sale)); }
          }
        }, entry.sale.id);
      }
      await context.setOffline(true); await page.reload();
      await imageMatches(page, entry.expected);
      const offlineDownloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Share invoice", exact: true }).click();
      const offlineDownload = await offlineDownloadPromise, offlineStream = await offlineDownload.createReadStream(), offlineChunks = [];
      for await (const chunk of offlineStream) offlineChunks.push(chunk);
      const offlineSharePdf = await inspectPdf(Buffer.concat(offlineChunks));
      await offlineDownload.delete();
      await page.evaluate((path) => { history.pushState({}, "", path); dispatchEvent(new PopStateEvent("popstate")); }, `/sales/${entry.sale.id}`);
      await page.getByText(entry.sale.invoice_no, { exact: true }).first().waitFor();
      await context.setOffline(false);
      evidence.push({ width, case: entry.label, online: true, cachedResolvedImage: true, printPdf, sharePdf, offlineSharePdf, legacyCacheWithoutResolvedField: entry.label === "pre-0007 embedded PNG", offlineInvoiceReload: true, offlineSaleDetail: true });
    }
    await context.close();
  }
  console.log(JSON.stringify({ ok: true, noScreenshots: true, evidence }, null, 2));
} finally { await browser.close(); }
