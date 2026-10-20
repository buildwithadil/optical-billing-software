// Assertions only: no screenshots, recordings, traces, or private browser state saved.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { base, fixture } from "./readiness-client.mjs";

const browser = await chromium.launch({ headless: true });
const results = [];
const qrDecode = process.env.READINESS_JSQR_MODULE ? (await import(pathToFileURL(process.env.READINESS_JSQR_MODULE))).default : null;
const pdfReader = process.env.READINESS_PDFJS_MODULE ? await import(pathToFileURL(process.env.READINESS_PDFJS_MODULE)) : null;
const assetResponses = [], assetTasks = [];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function assetManifest() {
  const response = await fetch(`${base}/login`);
  assert.equal(response.status, 200);
  const html = await response.text();
  const paths = [...new Set([...html.matchAll(/\b(?:src|href)="(\/assets\/[^" ]+\.(?:js|css))"/gu)].map((match) => match[1]))].sort();
  assert.ok(paths.some((path) => path.endsWith(".js")) && paths.some((path) => path.endsWith(".css")), "HTML must identify built JS and CSS assets");
  const assets = [];
  for (const path of paths) {
    const asset = await fetch(`${base}${path}`);
    assert.equal(asset.status, 200, path);
    const bytes = Buffer.from(await asset.arrayBuffer());
    assets.push({ path, sha256: sha256(bytes), bytes: bytes.length });
  }
  return { at: new Date().toISOString(), htmlSha256: sha256(html), assets };
}
const startingAssets = await assetManifest();
async function inspectPdf(bytes, sale, { onePage = false } = {}) {
  assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-", "Actual PDF bytes required");
  assert.ok(bytes.length > 1000, "PDF must contain invoice content");
  assert.ok(pdfReader, "READINESS_PDFJS_MODULE must point to the temporary pdfjs-dist legacy/build/pdf.mjs parser");
  const pdf = await pdfReader.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, disableFontFace: true }).promise;
  try {
    const dimensions = [], text = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const [left, bottom, right, top] = page.view;
      assert.ok(Math.abs(right - left - 360) < 0.75 && Math.abs(top - bottom - 504) < 0.75, `5×7 PDF page ${index}: ${right - left} × ${top - bottom} pt`);
      dimensions.push([right - left, top - bottom]);
      text.push((await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" "));
    }
       const content = text.join(" ").replace(/\s+/gu, " ");
    const total = `${Math.trunc(sale.total_paise / 100)}.${String(sale.total_paise % 100).padStart(2, "0")}`;
    const evidence = { bytes: bytes.length, pages: pdf.numPages, dimensionsPt: dimensions, textCharactersPerPage: text.map((value) => value.trim().length) };
    try {
      if (onePage) assert.equal(pdf.numPages, 1, "Typical two-item Lens/Frame/Rx/advance bill must print on one 5×7 page");
      // PDF text runs can split a number/name at a font or layout boundary.
      // Chromium's PDF text map exposes tabular Inter digits as private-use glyphs
      // with this print stylesheet; normalize that encoding before text assertions.
      const pdfText = (value) => value
        .replace(/[\uE071-\uE07A]/gu, (character) => String(character.codePointAt(0) - 0xE071))
        .replaceAll("\uEE55", "-");
      const compact = (value) => pdfText(value).replace(/\s+/gu, "").toLocaleLowerCase("en-IN");
       const commonTerms = ["Invoice", sale.invoice_no, fixture.customer.name, sale.shop_snapshot.billed_by ?? "", ...sale.items.flatMap((item) => [item.category_name, item.lens_name ?? ""]), "Qty", "Total", "Balance due", total, "₹"];
      for (const term of commonTerms.filter(Boolean)) assert.ok(compact(content).includes(compact(term)), `PDF missing ${term}`);
      if (sale.gst_applied) {
        for (const term of ["Tax Invoice", fixture.gst.name, "Tax", "Prescription", "SPH", "CYL", "AXIS", "ADD", "Payments received", "UPI"]) assert.ok(compact(content).includes(compact(term)), `GST PDF missing ${term}`);
        assert.ok(compact(content).includes("gst"), "GST invoice must contain GST wording");
      } else {
        assert.doesNotMatch(compact(content), /(?:gst|hsn|taxinvoice|taxable|cgst|sgst|igst)/u, "Non-GST invoice must omit GST wording");
      }
      assert.equal(compact(content).includes("hsn"), false);
      evidence.invoiceTextAndRupee = true;
    } catch (error) { error.evidence = { ...evidence, extractedTextPreview: content.slice(0, 500) }; throw error; }
    return evidence;
  } finally { await pdf.destroy(); }
}
async function record(name, run) {
  try { const evidence = await run(); results.push({ name, result: "PASS", ...(evidence ? { evidence } : {}) }); }
  catch (error) { results.push({ name, result: "FAIL", detail: error.message.slice(0, 900), ...(error.evidence ? { evidence: error.evidence } : {}) }); }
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
async function pickCatalogOption(page, editor, pickerIndex, pickerName, optionName) {
  await editor.locator('button[aria-haspopup="dialog"]').nth(pickerIndex).click();
  const picker = page.getByRole("dialog", { name: pickerName, exact: true });
  await picker.getByRole("searchbox").fill(optionName);
  await picker.getByRole("option", { name: optionName, exact: true }).click();
}
async function overflow(page, name) {
  await record(name, async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "Horizontal document overflow"));
}
for (const width of [360, 768, 1280]) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const requestedAssets = [];
  page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.startsWith("/assets/")) requestedAssets.push(path); });
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.startsWith("/assets/")) return;
    assetTasks.push((async () => {
      const bytes = await response.body();
      assetResponses.push({ width, path, status: response.status(), sha256: sha256(bytes), bytes: bytes.length, at: new Date().toISOString() });
    })().catch((error) => assetResponses.push({ width, path, error: error.message })));
  });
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
    await page.getByLabel("Billed by", { exact: true }).selectOption({ label: "Readiness Keeper" });
    await page.getByLabel("Search name or phone").fill(fixture.customer.name);
    await page.getByText(fixture.customer.name, { exact: true }).first().click();
    await click(page, "Continue");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add item" });
    assert.equal(await dialog.getByLabel("Item name", { exact: true }).count(), 0);
    assert.equal(await dialog.getByLabel("HSN", { exact: true }).count(), 0);
    await pickCatalogOption(page, dialog, 0, "Category", "Lens");
    await pickCatalogOption(page, dialog, 1, "Lens name", fixture.lens.name);
    await dialog.locator("label").filter({ hasText: "Price" }).locator("input").fill("118");
    await dialog.locator("label").filter({ hasText: "GST" }).locator("input").fill("18");
    await dialog.getByRole("button", { name: "Add item", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await pickCatalogOption(page, dialog, 0, "Category", "Frame");
    await dialog.locator("label").filter({ hasText: "Price" }).locator("input").fill("100");
    await dialog.locator("label").filter({ hasText: "GST" }).locator("input").fill("18");
    await dialog.getByRole("button", { name: "Add item", exact: true }).click();
    await click(page, "Continue");
    await page.getByLabel("Right cylinder", { exact: true }).fill("-0.5");
    await page.getByLabel("Right axis", { exact: true }).fill("90");
    await overflow(page, `${width}: prescription overflow`);
    await page.getByRole("button", { name: "Back", exact: true }).first().waitFor();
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
    await page.getByLabel("Delivery date", { exact: true }).fill(fixture.deliveryDate);
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/sales") && response.request().method() === "POST");
    const saleRequest = page.waitForRequest((request) => request.url().endsWith("/api/sales") && request.method() === "POST");
    void saved.catch(() => undefined);
    void saleRequest.catch(() => undefined);
    await click(page, "Payment received"); const response = await saved; assert.equal(response.status(), 201);
    const request = await saleRequest; assert.equal(request.postDataJSON().delivery_date, fixture.deliveryDate);
    const sale = await response.json(); await page.waitForURL(/\/invoice\//);
    assert.equal(sale.shop_snapshot.billed_by, "Readiness Keeper");
    assert.equal(sale.items.length, 2);
    assert.deepEqual(sale.items.map((item) => item.category_name), ["Lens", "Frame"]);
    assert.equal(sale.total_paise, 21800);
    assert.equal(sale.delivery_date, fixture.deliveryDate);
    assert.ok(sale.logo_ids.length > 0, "Fresh readiness sale must snapshot active brand logos");
    await record(`${width}: selected brand logo strip`, async () => {
      const strip = page.locator(".invoice-brand-strip");
      await strip.waitFor({ state: "visible" });
      assert.equal(await strip.locator("img").count(), sale.logo_ids.length);
      assert.deepEqual(await strip.locator("img").evaluateAll((images) => images.map((image) => image.getAttribute("data-logo-id"))), sale.logo_ids);
    });
    await page.emulateMedia({ media: "print" });
    await page.locator(".invoice-page").waitFor({ state: "visible" });
     const invoice = await page.locator(".invoice-page").innerText();
     assert.ok(invoice.includes([sale.shop_snapshot.phone, sale.shop_snapshot.phone2].filter(Boolean).join(", ")), "Invoice screen must print both shop phones with a comma");
    for (const term of ["Tax Invoice", fixture.gst.gstin, "GST", "Prescription", fixture.lens.name]) assert.ok(invoice.toLowerCase().includes(term.toLowerCase()), term);
    assert.equal(/\bHSN\b/u.test(invoice), false, "Removed HSN column must be absent");
    assert.equal(sale.items[0].lens_name, fixture.lens.name);
    await record(`${width}: typical 5×7 print PDF is one page (in memory)`, async () => {
      assert.equal(await page.locator(".invoice-page").getAttribute("data-paper-format"), "5X7");
      await page.evaluate(async () => { await document.fonts.ready; });
      const viewport = page.viewportSize();
      let layout;
      try {
        // Measure at @page's 117 × 167.8 mm content area (5 mm margins), independently of the screen viewport.
        await page.setViewportSize({ width: 435, height: 627 });
        await page.evaluate(async () => { document.body.getBoundingClientRect(); await document.fonts.ready; });
        layout = await page.locator(".invoice-page").evaluate((article) => {
          const box = (element) => {
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            return { width: rect.width, height: rect.height, minHeight: style.minHeight, font: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight, numeric: style.fontVariantNumeric, features: style.fontFeatureSettings };
          };
          return { article: box(article), screen: box(article.parentElement), headings: [...article.querySelectorAll(".invoice-shop-name,.invoice-title,.invoice-total-row")].map(box), rows: article.querySelectorAll("tbody tr").length, sections: [...article.children].map((element) => ({ class: element.className, ...box(element) })) };
        });
        assert.ok(layout.article.width <= 117 / 25.4 * 96 + 0.5, "Print content exceeds 117 mm width");
        assert.ok(layout.article.height <= 167.8 / 25.4 * 96, "Print content exceeds 167.8 mm height");
        assert.equal(layout.article.minHeight, "0px");
        assert.equal(layout.screen.minHeight, "0px");
        assert.equal(layout.article.fontSize, "11.3333px", "Readable 8.5 pt print body required");
        assert.ok(layout.headings.every((heading) => heading.font.startsWith("Satoshi")), "Shop name and totals must use Satoshi");
        assert.equal(layout.rows, 2);
        assert.ok(layout.sections.every((section) => section.height > 0), "All invoice sections must remain visible");
      } finally { await page.setViewportSize(viewport); }
      let evidence;
      try { evidence = await inspectPdf(await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false }), sale, { onePage: true }); }
      catch (error) { error.evidence = { ...error.evidence, layout }; throw error; }
      return { ...evidence, layout };
    });
    await page.emulateMedia({ media: "screen" });
    await record(`${width}: Share invoice actual PDF download fallback`, async () => {
      assert.equal(requestedAssets.some((path) => /\/(?:invoice-pdf-|jspdf\.)/u.test(path)), false, "PDF/font implementation must remain lazy before sharing");
      // Force only the unsupported-file-sharing capability; PDF generation and download are real.
      await page.evaluate(() => Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false }));
      const pending = page.waitForEvent("download", { timeout: 30000 }); void pending.catch(() => undefined);
      await page.getByRole("button", { name: "Share invoice", exact: true }).click();
      const download = await pending;
      try {
        const toast = page.getByRole("status");
        await toast.waitFor({ state: "visible" });
        assert.equal(await toast.evaluate((node) => [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("").trim()), "Invoice downloaded");
        assert.equal(download.suggestedFilename(), `${sale.invoice_no.replaceAll("/", "-")}.pdf`);
        assert.equal(await download.failure(), null);
        const stream = await download.createReadStream(); assert.ok(stream, "Downloaded PDF must be readable");
        const chunks = []; for await (const chunk of stream) chunks.push(chunk);
        const evidence = await inspectPdf(Buffer.concat(chunks), sale);
        assert.ok(requestedAssets.some((path) => /\/invoice-pdf-/u.test(path)), "Lazy invoice PDF chunk requested");
        assert.ok(requestedAssets.some((path) => /\/jspdf\./u.test(path)), "Lazy PDF library chunk requested");
        return { ...evidence, filename: download.suggestedFilename(), unsupportedFileSharingForced: true, actualDownload: true, toast: "Invoice downloaded" };
      } finally { await download.delete(); }
    });
    await record(`${width}: native-share AbortError stays silent (API simulation)`, async () => {
      await page.reload();
      await page.locator(".invoice-phone-preview").waitFor({ state: width < 768 ? "visible" : "attached" });
      await page.evaluate(() => {
        window.__readinessShareCancel = { calls: 0 };
        Object.defineProperty(navigator, "canShare", { configurable: true, value: ({ files }) => files?.length === 1 && files[0].type === "application/pdf" });
        Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }) => {
          const file = files[0];
          window.__readinessShareCancel = { calls: window.__readinessShareCancel.calls + 1, filename: file.name, type: file.type, header: new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) };
          throw new DOMException("Synthetic share-sheet cancellation", "AbortError");
        } });
      });
      const downloads = []; const onDownload = (download) => downloads.push(download.suggestedFilename());
      page.on("download", onDownload);
      try {
        await page.getByRole("button", { name: "Share invoice", exact: true }).click();
        await page.waitForFunction(() => window.__readinessShareCancel.calls === 1 && !document.querySelector('button[aria-busy="true"]'), undefined, { timeout: 30000 });
        await page.waitForTimeout(200);
        const simulated = await page.evaluate(() => window.__readinessShareCancel);
        assert.deepEqual(simulated, { calls: 1, filename: `${sale.invoice_no.replaceAll("/", "-")}.pdf`, type: "application/pdf", header: "%PDF-" });
        assert.deepEqual(downloads, [], "Cancellation must not fall back to a download");
        assert.equal(await page.getByRole("status").count(), 0, "Cancellation must not show a success or error toast");
        assert.equal(await page.getByText("PDF saved.", { exact: true }).count(), 0);
        assert.equal(await page.getByText("Unable to share invoice. Please try again.", { exact: true }).count(), 0);
        return { apiSimulation: true, realPhoneShareSheet: "NOT TESTED", silent: true, downloads: 0 };
      } finally { page.off("download", onDownload); }
    });
     await page.goto(`${base}/sales/${sale.id}`);
     await page.getByText(`Billed by: ${sale.shop_snapshot.billed_by}`, { exact: true }).waitFor();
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
    try {
      return await inspectPdf(await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false }), fixture.plainSale, { onePage: true });
    } finally { await page.emulateMedia({ media: "screen" }); }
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
      for (const [tab, path] of [["Users", "users"], ["Categories & lenses", "categories"], ["Branding", "branding"], ["Data & audit", "data-audit"], ["Shops", "shops"]]) {
        await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: tab, exact: true }).click();
        await page.waitForURL(`**/settings/${path}`);
      }
    }
    await overflow(page, `${width}: settings overflow`);
  });
  await record(`${width}: admin removal confirmations`, async () => {
    await page.goto(`${base}/settings/categories`);
    const categoryRemove = page.getByRole("button", { name: "Remove", exact: true }).first();
    await categoryRemove.waitFor();
    await categoryRemove.click();
    const categoryDialog = page.getByRole("dialog", { name: "Remove category", exact: true });
    await categoryDialog.waitFor();
    assert.match(await categoryDialog.innerText(), /past bill|hidden instead/i);
    await categoryDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.goto(`${base}/settings/branding`);
    const logoRemove = page.getByRole("button", { name: "Remove", exact: true }).first();
    await logoRemove.waitFor();
    await logoRemove.click();
    const logoDialog = page.getByRole("dialog", { name: "Remove brand logo", exact: true });
    await logoDialog.waitFor();
    assert.match(await logoDialog.innerText(), /past bill|hidden instead/i);
    await logoDialog.getByRole("button", { name: "Cancel", exact: true }).click();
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
  await Promise.all(assetTasks);
  await context.close();
}
await record("served asset identity stable across browser run", async () => {
  const endingAssets = await assetManifest();
  assert.deepEqual(endingAssets.assets, startingAssets.assets, "Assets changed during readiness; rerun on a stable build");
  assert.equal(endingAssets.htmlSha256, startingAssets.htmlSha256, "Entry HTML changed during readiness");
  assert.deepEqual(assetResponses.filter((response) => response.error), []);
  for (const width of [360, 768, 1280]) for (const expected of startingAssets.assets) {
    const observed = assetResponses.filter((response) => response.width === width && response.path === expected.path);
    assert.ok(observed.length, `${width}: browser did not load ${expected.path}`);
    assert.ok(observed.every((response) => response.sha256 === expected.sha256), `${width}: served bytes differed for ${expected.path}`);
  }
  return { start: startingAssets, end: endingAssets, responses: assetResponses };
});
await browser.close();
if (process.env.READINESS_OUTPUT) await writeFile(process.env.READINESS_OUTPUT, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
if (results.some((result) => result.result === "FAIL")) process.exitCode = 1;
