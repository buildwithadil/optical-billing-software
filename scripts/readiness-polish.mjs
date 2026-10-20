// Local synthetic assertions only. No screenshots, video, traces, storage-state,
// downloads, fixture copies, or payload files. The parent supplies READINESS_FIXTURE.
// Optional: READINESS_PDFJS_MODULE = pdfjs-dist/legacy/build/pdf.mjs.
// A full seven-logo fixture cannot exercise active -> hidden/deleted brand cases
// without changing shared data; those cases are reported as NOT TESTED explicitly.
import { randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const widths = [360, 768, 1280];
const requestedTimeout = Number(process.env.READINESS_POLISH_TIMEOUT_MS ?? 420000);
const timeoutMs = Number.isFinite(requestedTimeout) ? Math.min(600000, Math.max(30000, requestedTimeout)) : 420000;
const results = [];
const owned = new Map();
const sharedIds = new Set();
const runAbort = new AbortController();
const originalFetch = globalThis.fetch;
let browser, base, fixture, api, apiResult, loginApi, pdfjs, shop, customer, prescription, biller, actor, draftCategory;
let expired = false;
let apiReady = false;
let closing = false;
const startedAt = Date.now();

class CheckFailure extends Error {
  constructor(code) { super(code); this.name = "CheckFailure"; this.code = code; }
}
function check(value, code) { if (!value) throw new CheckFailure(code); }
function equal(actual, expected, code) { check(isDeepStrictEqual(actual, expected), code); }
const uniqueName = (label) => `Polish ${label} ${randomBytes(6).toString("hex").replace(/[0-9a-f]/gu, (char) => String.fromCharCode(97 + Number.parseInt(char, 16)))}`;
function skip(width, name, reason) { results.push({ width, name, result: "NOT TESTED", reason }); }
async function bounded(promise, ms, code) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new CheckFailure(code)), ms); })]); }
  finally { clearTimeout(timer); }
}
async function record(width, name, run) {
  if (expired) throw new CheckFailure("RUN_TIMEOUT");
  try {
    const evidence = await run();
    results.push({ width, name, result: "PASS", ...(evidence ? { evidence } : {}) });
    return true;
  } catch (error) {
    // Never emit Playwright call logs, assertion operands, URLs, names, IDs,
    // credentials, fixture contents, response bodies, or extracted invoice text.
    results.push({ width, name, result: "FAIL", code: error instanceof CheckFailure ? error.code : error?.name === "TimeoutError" ? "BROWSER_TIMEOUT" : "UNEXPECTED_ERROR" });
    if (expired) throw new CheckFailure("RUN_TIMEOUT");
    return false;
  }
}

const kinds = {
  category: { path: "/api/categories", key: "categories", section: "Categories", dialog: "Remove category", action: "category.remove", entity: "categories" },
  lens: { path: "/api/lens-names", key: "lens_names", section: "Lens names", dialog: "Remove lens name", action: "lens_name.remove", entity: "lens_names" },
  brand: { path: "/api/brand-logos", key: "brand_logos", section: "Brand logos on invoices", dialog: "Remove brand logo", action: "brand_logo.remove", entity: "brand_logos" }
};
async function list(kind, all = true) {
  const spec = kinds[kind];
  return (await api("GET", `${spec.path}${all && kind !== "brand" ? "?include_inactive=1" : ""}`))[spec.key];
}
function remember(kind, row, name) {
  check(row?.id && row.name === name && !sharedIds.has(row.id), "SYNTHETIC_ITEM_OWNERSHIP");
  owned.set(row.id, { kind, row, referenced: false });
  return row;
}
function requireOwned(item) { check(owned.has(item.id) && !sharedIds.has(item.id), "MUTATION_REQUIRES_OWNED_ITEM"); }
async function createItem(kind, { active = true, dataUrl } = {}) {
  const name = uniqueName(kind === "brand" ? "Brand" : kind === "lens" ? "Lens" : "Category");
  const input = kind === "brand" ? { name, data_url: dataUrl, active, sort_order: 0 }
    : kind === "category" ? { name, kind: "service", requires_rx: false, active, sort_order: 0 } : { name };
  const item = remember(kind, await api("POST", kinds[kind].path, input), name);
  if (kind === "lens" && !active) await api("PATCH", kinds[kind].path, { id: item.id, active: false });
  return { ...item, active };
}

// The audit API accepts an action filter, not an entity_id query parameter.
// Paginate each filtered action and then match the exact entity ID client-side.
async function removalAudit(kind, id) {
  const spec = kinds[kind], entries = [];
  let offset = 0;
  for (let page = 0; page < 40; page++) {
    const query = new URLSearchParams({ action: spec.action, limit: "25", offset: String(offset) });
    const payload = await api("GET", `/api/audit?${query}`);
    check(Array.isArray(payload.audit), "AUDIT_RESPONSE_SHAPE");
    entries.push(...payload.audit.filter((entry) => entry.action === spec.action && entry.entity_id === id));
    if (payload.next_cursor === null) return entries;
    const next = Number(payload.next_cursor);
    check(Number.isSafeInteger(next) && next > offset, "AUDIT_CURSOR_PROGRESS");
    offset = next;
  }
  throw new CheckFailure("AUDIT_PAGINATION_BOUND");
}
async function auditAdded(kind, item, before, outcome) {
  const after = await removalAudit(kind, item.id);
  check(before.every((old) => after.some((entry) => entry.id === old.id)), "AUDIT_HISTORY_RETAINED");
  const added = after.filter((entry) => !before.some((old) => old.id === entry.id));
  check(added.length === 1 && after.length === before.length + 1, "ONE_REMOVAL_AUDIT_PER_ACTION");
  const entry = added[0], meta = JSON.parse(entry.meta_json ?? "null");
  check(entry.entity === kinds[kind].entity && entry.entity_id === item.id && entry.user_id === actor.id, "REMOVAL_AUDIT_ENTITY_AND_ACTOR");
  check(meta?.outcome === outcome && meta.name === item.name, "REMOVAL_AUDIT_OUTCOME_AND_NAME");
  const count = kind === "category" ? meta.sale_item_count : meta.reference_count;
  check(Number.isInteger(count) && (outcome === "hidden" ? count > 0 : count === 0), "REMOVAL_AUDIT_REFERENCE_COUNT");
}
async function unchangedSale(baseline) {
  if (!baseline) return;
  equal(await api("GET", `/api/sales/${baseline.id}`), baseline, "COMPLETE_INVOICE_PAYMENT_RX_UNCHANGED");
}

async function login(page) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Username", { exact: true }).fill(fixture.username);
  await page.getByLabel("Password or PIN", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "New sale", exact: true }).waitFor();
  await page.getByLabel("Change shop", { exact: true }).selectOption(shop.id);
}
function section(page, kind) {
  return page.getByRole("heading", { name: kinds[kind].section, exact: true }).locator("xpath=ancestor::section[1]");
}
async function openSettings(page, kind) {
  const [response] = await Promise.all([
    page.waitForResponse((entry) => matches(entry, "GET", kinds[kind].path)
      && (kind === "brand" || new URL(entry.url()).searchParams.get("include_inactive") === "1")),
    page.goto(`${base}/settings/${kind === "brand" ? "branding" : "categories"}`)
  ]);
  equal(response.status(), 200, "LIVE_SETTINGS_LIST_LOADED");
  await response.finished();
  await section(page, kind).waitFor();
  if (kind === "brand") {
    await page.getByText("Loading logos…", { exact: true }).waitFor({ state: "hidden" });
  }
}
async function expandHidden(page, kind) {
  if (kind === "brand") return;
  const toggle = section(page, kind).getByRole("button", { name: /^Hidden \(\d+\)$/u });
  if (await toggle.count() && await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
}
async function rowFor(page, kind, item) {
  if (kind === "brand") {
    const row = section(page, kind).locator("article").filter({ has: page.getByRole("img", { name: item.name, exact: true }) });
    await row.waitFor();
    return row;
  }
  // A hidden accordion may appear only after the async list has loaded.
  await page.waitForFunction(({ title, name }) => [...document.querySelectorAll("section")].some((entry) =>
    [...entry.querySelectorAll("h3")].some((heading) => heading.textContent === title)
      && ([...entry.querySelectorAll("button")].some((button) => button.textContent === name)
        || [...entry.querySelectorAll("button")].some((button) => /^Hidden \(/u.test(button.textContent)))), { title: kinds[kind].section, name: item.name });
  await expandHidden(page, kind);
  const button = section(page, kind).getByRole("button", { name: item.name, exact: true });
  await button.waitFor();
  return button.locator("xpath=ancestor::*[@data-catalog-row][1]");
}
async function dismissToast(page) {
  const dismiss = page.getByRole("status").getByRole("button", { name: "Dismiss", exact: true });
  if (await dismiss.count()) await dismiss.click();
}
async function toastEquals(page, message) {
  await page.waitForFunction((expected) => [...document.querySelectorAll('[role="status"]')].some((node) =>
    [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("").trim() === expected), message);
}
async function noOverflow(page) {
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "DOCUMENT_HORIZONTAL_OVERFLOW");
}
async function dialogFor(page, kind, item) {
  requireOwned(item);
  const row = await rowFor(page, kind, item);
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: kinds[kind].dialog, exact: true });
  await dialog.waitFor();
  check(await dialog.getByText(item.name, { exact: true }).count() === 1, "CONFIRMATION_NAMES_SELECTED_ITEM");
  check(/past bill.*hidden instead/iu.test(await dialog.innerText()), "CONFIRMATION_EXPLAINS_SNAPSHOT_RETENTION");
  return dialog;
}
function matches(response, method, path) { return response.request().method() === method && new URL(response.url()).pathname === path; }
async function cancelRemoval(page, kind, item, baseline) {
  const before = await removalAudit(kind, item.id), inventory = await list(kind);
  const requests = [];
  const observe = (request) => { if (request.method() === "DELETE" && new URL(request.url()).pathname === `${kinds[kind].path}/${item.id}`) requests.push(true); };
  page.on("request", observe);
  try {
    const dialog = await dialogFor(page, kind, item);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    equal(await list(kind), inventory, "CANCEL_RETAINS_SERVER_LIST");
    equal(await removalAudit(kind, item.id), before, "CANCEL_HAS_NO_REMOVAL_AUDIT");
    equal(requests.length, 0, "CANCEL_SENDS_NO_DELETE");
    await rowFor(page, kind, item);
    await unchangedSale(baseline);
  } finally { page.off("request", observe); }
}
async function remove(page, kind, item, outcome, baseline) {
  requireOwned(item);
  await dismissToast(page);
  const before = await removalAudit(kind, item.id);
  const dialog = await dialogFor(page, kind, item);
  const [response] = await Promise.all([
    page.waitForResponse((entry) => matches(entry, "DELETE", `${kinds[kind].path}/${item.id}`)),
    dialog.getByRole("button", { name: "Remove", exact: true }).click()
  ]);
  equal(response.status(), 200, "REAL_DELETE_STATUS");
  const payload = await response.json();
  check(payload.ok === true && payload.outcome === outcome && typeof payload.message === "string" && payload.message.length > 0, "REAL_DELETE_OUTCOME_AND_MESSAGE");
  await toastEquals(page, payload.message);
  await dialog.waitFor({ state: "hidden" });
  const retained = (await list(kind)).find((entry) => entry.id === item.id);
  if (outcome === "deleted") {
    check(!retained, "UNUSED_ITEM_PERMANENTLY_DELETED");
    const name = kind === "brand" ? section(page, kind).getByRole("img", { name: item.name, exact: true }) : section(page, kind).getByRole("button", { name: item.name, exact: true });
    await name.waitFor({ state: "detached" });
  } else {
    check(retained?.active === false, "REFERENCED_ITEM_HIDDEN_ON_SERVER");
    const row = await rowFor(page, kind, item);
    await row.getByText("Hidden", { exact: true }).waitFor();
    check(await row.getByRole("button", { name: "Remove", exact: true }).isEnabled(), "HIDDEN_ITEM_REMAINS_REMOVABLE_BY_ADMIN");
  }
  await auditAdded(kind, item, before, outcome);
  await unchangedSale(baseline);
}
async function failedRemoval(page, kind, item, baseline) {
  requireOwned(item);
  await dismissToast(page);
  await expandHidden(page, kind);
  const inventory = await list(kind), before = await removalAudit(kind, item.id);
   const rows = kind === "brand" ? section(page, kind).locator("article") : section(page, kind).locator("[data-catalog-row]");
   const visibleCount = await rows.getByRole("button", { name: "Remove", exact: true }).count();
  const path = `${kinds[kind].path}/${item.id}`, routeUrl = `${base}${path}`;
  let forced = 0;
  const handler = async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    forced++;
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Synthetic removal failure", code: "READINESS_POLISH_DELETE_FAILURE" }) });
  };
  await page.evaluate(() => {
    const read = () => [...document.querySelectorAll('[role="status"]')].map((node) =>
      [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("").trim());
    window.__polishToasts = [];
    window.__polishToastObserver = new MutationObserver(() => window.__polishToasts.push(...read()));
    window.__polishToastObserver.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.route(routeUrl, handler);
  try {
    const dialog = await dialogFor(page, kind, item);
    const [response] = await Promise.all([
      page.waitForResponse((entry) => matches(entry, "DELETE", path)),
      dialog.getByRole("button", { name: "Remove", exact: true }).click()
    ]);
    equal(response.status(), 503, "FORCED_DELETE_REACHED_BROWSER");
    await toastEquals(page, "Something went wrong. Try again.");
    equal(forced, 1, "EXACTLY_ONE_FORCED_DELETE");
    equal(await list(kind), inventory, "FAILED_DELETE_RETAINS_COMPLETE_LIST");
    equal(await removalAudit(kind, item.id), before, "FAILED_DELETE_HAS_NO_REMOVAL_AUDIT");
    equal(await rows.getByRole("button", { name: "Remove", exact: true }).count(), visibleCount, "FAILED_DELETE_RETAINS_MOUNTED_LIST");
    await rowFor(page, kind, item);
    const seen = await page.evaluate(() => window.__polishToasts);
    check(seen.includes("Something went wrong. Try again.") && !seen.some((text) => /removed\.|used on past bills/iu.test(text)), "FAILED_DELETE_NO_FALSE_SUCCESS_TOAST");
    await unchangedSale(baseline);
  } finally {
    await page.unroute(routeUrl, handler);
    await page.evaluate(() => { window.__polishToastObserver?.disconnect(); delete window.__polishToastObserver; delete window.__polishToasts; });
    const dialog = page.getByRole("dialog", { name: kinds[kind].dialog, exact: true });
    if (await dialog.isVisible()) await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  }
}

async function formLayout(page, form, labels, width) {
  const controls = [...labels.map((label) => form.getByLabel(label, { exact: true })), form.getByRole("button", { name: "Add", exact: true })];
  const boxes = [];
  // Measure every control at the same scroll position, including stacked forms
  // taller than the viewport. Scrolling each control would corrupt y comparisons.
  await form.scrollIntoViewIfNeeded();
  for (const control of controls) {
    const box = await control.boundingBox();
    check(box && box.height >= 44 && box.width > 0 && box.x >= -1 && box.x + box.width <= width + 1, "ADD_FORM_CONTROL_FITS_VIEWPORT");
    boxes.push(box);
  }
  if (width < 640) {
    check(boxes.every((box, index) => index === 0 || box.y >= boxes[index - 1].y + boxes[index - 1].height - 1), "COMPACT_FORM_STACKS_CONTROLS");
  } else {
    const bottom = boxes[0].y + boxes[0].height;
    check(boxes.every((box, index) => Math.abs(box.y + box.height - bottom) <= 2 && (index === 0 || box.x >= boxes[index - 1].x + boxes[index - 1].width - 1)), "WIDE_FORM_ALIGNS_NAME_TYPE_ADD");
  }
  check(await form.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), "ADD_FORM_INTERNAL_OVERFLOW");
  await noOverflow(page);
}
async function addForms(page, width, state) {
  await openSettings(page, "category");
  const categoryForm = page.getByRole("form", { name: "Add category", exact: true });
  const lensForm = page.getByRole("form", { name: "Add lens name", exact: true });
  await categoryForm.waitFor(); await lensForm.waitFor();
  await formLayout(page, categoryForm, ["Category name", "Type"], width);
  await formLayout(page, lensForm, ["Lens name"], width);
  const categoryName = uniqueName("Rx Category"), lensName = uniqueName("Lens Name");
  await categoryForm.getByLabel("Category name", { exact: true }).fill(categoryName);
  await categoryForm.getByLabel("Type", { exact: true }).selectOption("lens");
  await categoryForm.getByLabel("Requires prescription", { exact: true }).check();
  const [categoryResponse] = await Promise.all([
    page.waitForResponse((response) => matches(response, "POST", kinds.category.path)),
    categoryForm.getByLabel("Category name", { exact: true }).press("Enter")
  ]);
  equal(categoryResponse.status(), 201, "ENTER_CREATES_CATEGORY");
  state.category = remember("category", await categoryResponse.json(), categoryName);
  await section(page, "category").getByRole("button", { name: categoryName, exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('form[aria-label="Add category"] input')?.value === "");
  equal(await categoryForm.getByLabel("Type", { exact: true }).inputValue(), "other", "CATEGORY_TYPE_RESETS");
  check(!await categoryForm.getByLabel("Requires prescription", { exact: true }).isChecked(), "CATEGORY_RX_RESETS");
  await lensForm.getByLabel("Lens name", { exact: true }).fill(lensName);
  const [lensResponse] = await Promise.all([
    page.waitForResponse((response) => matches(response, "POST", kinds.lens.path)),
    lensForm.getByLabel("Lens name", { exact: true }).press("Enter")
  ]);
  equal(lensResponse.status(), 201, "ENTER_CREATES_LENS_NAME");
  state.lens = remember("lens", await lensResponse.json(), lensName);
  await section(page, "lens").getByRole("button", { name: lensName, exact: true }).waitFor();
  equal(await lensForm.getByLabel("Lens name", { exact: true }).inputValue(), "", "LENS_FORM_RESETS");
  await page.reload();
  await rowFor(page, "category", state.category); await rowFor(page, "lens", state.lens);
  const persistedCategory = (await list("category")).find((item) => item.id === state.category.id);
  check(persistedCategory?.kind === "lens" && persistedCategory.requires_rx === true && persistedCategory.active === true, "CATEGORY_TYPE_AND_RX_PERSIST");
  check((await list("lens")).some((item) => item.id === state.lens.id && item.name === lensName && item.active), "LENS_NAME_PERSISTS");
  await formLayout(page, categoryForm, ["Category name", "Type"], width);
  await formLayout(page, lensForm, ["Lens name"], width);
  return { namedMountedForms: true, enterSubmitsBoth: true, typeAndRequiresRxPersist: true, responsiveLayout: true, noOverflow: true };
}

async function hasBrandSlot() { return (await list("brand")).filter((item) => item.active).length < 7; }
async function syntheticImage(page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 120; canvas.height = 32;
    const ctx = canvas.getContext("2d"); ctx.fillStyle = "#176b52"; ctx.fillRect(0, 0, 120, 32);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(8, 8, 24, 16); ctx.fillStyle = "#f3b53e"; ctx.fillRect(44, 8, 68, 16);
    return canvas.toDataURL("image/png");
  });
}
async function makeReference(page, state) {
  // Explicit saved logo IDs are accepted even for hidden brands. Start this
  // owned logo hidden so the invoice baseline exists during EVERY removal test
  // without occupying the single active slot needed by the unused-brand test.
  state.brand = await createItem("brand", { active: false, dataUrl: await syntheticImage(page) });
  state.brandStartedActive = false;
  const created = await api("POST", "/api/sales", {
    id: randomUUID(), shop_id: shop.id, customer_id: customer.id, prescription_id: prescription.id,
    billed_by_user_id: biller.id, logo_ids: [state.brand.id], delivery_date: state.date,
    items: [{ category_id: state.category.id, category_name: state.category.name, lens_name: state.lens.name, qty: 2, unit_price_paise: 12500 }],
    discount: { type: "amount", amount_paise: 100 }, notes: "Synthetic polish snapshot",
    first_payment: { id: randomUUID(), method: "cash", amount_paise: 5000, note: "Synthetic advance" }
  });
  // Mark references immediately, even if a later assertion fails.
  for (const item of [state.category, state.lens, state.brand]) owned.get(item.id).referenced = true;
  const baseline = await api("GET", `/api/sales/${created.id}`);
  check(baseline.items.length === 1 && baseline.items[0].category_id === state.category.id && baseline.items[0].category_name === state.category.name && baseline.items[0].lens_name === state.lens.name, "REFERENCE_SALE_CATALOG_SNAPSHOT");
  check(baseline.payments.length === 1 && baseline.payments[0].amount_paise === 5000 && baseline.paid_paise === 5000 && baseline.balance_paise > 0, "REFERENCE_SALE_HAS_REAL_PAYMENT");
  check(baseline.prescription?.id === prescription.id && baseline.prescription.r_cyl === -0.5 && baseline.prescription.l_axis === 85, "REFERENCE_SALE_HAS_COMPLETE_RX");
  check(baseline.shop_snapshot.billed_by === biller.name && baseline.created_by === actor.id, "BILLER_DIFFERS_FROM_AUTHENTICATED_ACTOR");
  equal(baseline.logo_ids, [state.brand.id], "ONLY_OWN_BRAND_IS_REFERENCED");
  check(baseline.shop_logo_data_url === null, "NO_SHOP_IMAGE_CONFOUNDS_BRAND_PDF_CHECK");
  state.baseline = baseline;
  return { apiCreatedReference: true, completeSaleReadBack: true, paymentAndRxPresent: true, separateBillerAndActor: true, ownedBrandInitiallyHiddenToReserveActiveSlot: true };
}
async function unusedCases(page, width, kind, baseline) {
  const dataUrl = kind === "brand" ? await syntheticImage(page) : undefined;
  const activePossible = kind !== "brand" || await hasBrandSlot();
  if (activePossible) {
    let item;
    const prepared = await record(width, `${kind}: prepare unused active item`, async () => { item = await createItem(kind, { dataUrl }); await openSettings(page, kind); await rowFor(page, kind, item); });
    if (prepared) {
      await record(width, `${kind}: forced failed DELETE retains list and has no success`, async () => { await failedRemoval(page, kind, item, baseline); return { boundaryForced: "DELETE 503", uiAndServerListRetained: true, noSuccessToast: true, noRemovalAudit: true }; });
      await record(width, `${kind}: unused active cancel then live delete`, async () => { await cancelRemoval(page, kind, item, baseline); await remove(page, kind, item, "deleted", baseline); return { confirmationName: true, cancel: true, actualServerMessageToast: true, outcome: "deleted", actionFilteredEntityAudit: true }; });
    }
  } else {
    skip(width, `${kind}: unused active cancel then live delete`, "ACTIVE_BRAND_CAP_FULL_REQUIRES_ONE_FREE_SLOT");
  }
  await record(width, `${kind}: already-hidden unused cancel then live delete`, async () => {
    const item = await createItem(kind, { active: false, dataUrl });
    await openSettings(page, kind); await rowFor(page, kind, item);
    if (!activePossible) await failedRemoval(page, kind, item, baseline);
    await cancelRemoval(page, kind, item, baseline);
    await remove(page, kind, item, "deleted", baseline);
    return { previouslyHidden: true, confirmationName: true, cancel: true, actualServerMessageToast: true, outcome: "deleted", actionFilteredEntityAudit: true, failedDeleteAlsoChecked: !activePossible };
  });
}
async function hiddenManageability(page, kind, item, baseline) {
  requireOwned(item);
  let row = await rowFor(page, kind, item);
  await row.getByText("Hidden", { exact: true }).waitFor();
  if (kind === "brand") {
    // Renaming a hidden brand remains possible even when the active cap is full.
    const renamed = uniqueName("Managed Brand");
    await row.getByLabel("Name", { exact: true }).fill(renamed);
    const [response] = await Promise.all([
      page.waitForResponse((entry) => matches(entry, "PATCH", kinds.brand.path) && entry.request().postDataJSON()?.id === item.id),
      row.getByLabel("Name", { exact: true }).press("Enter")
    ]);
    equal(response.status(), 200, "HIDDEN_BRAND_ADMIN_RENAME");
    item.name = renamed;
    row = await rowFor(page, kind, item);
    check(await row.getByRole("switch", { name: `Hide ${renamed}`, exact: true }).isChecked(), "HIDDEN_BRAND_RENAME_PRESERVES_VISIBILITY");
    const saved = (await list(kind)).find((entry) => entry.id === item.id);
    check(saved?.name === renamed && saved.active === false, "HIDDEN_BRAND_ADMIN_EDIT_PERSISTS");
  } else {
    for (const active of [true, false]) {
      row = await rowFor(page, kind, item);
      const [response] = await Promise.all([
        page.waitForResponse((entry) => matches(entry, "PATCH", kinds[kind].path) && entry.request().postDataJSON()?.id === item.id),
        row.getByRole("button", { name: `${active ? "Show" : "Hide"} ${item.name}`, exact: true }).click()
      ]);
      equal(response.status(), 200, "HIDDEN_CATALOG_ADMIN_TOGGLE");
      check((await list(kind)).find((entry) => entry.id === item.id)?.active === active, "HIDDEN_CATALOG_VISIBILITY_PERSISTS");
      await (await rowFor(page, kind, item)).getByText(active ? "Active" : "Hidden", { exact: true }).waitFor();
      await unchangedSale(baseline);
    }
  }
  await page.reload();
  row = await rowFor(page, kind, item);
  await row.getByText("Hidden", { exact: true }).waitFor();
  check(await row.getByRole("button", { name: "Remove", exact: true }).isEnabled(), "HIDDEN_ADMIN_MANAGEMENT_SURVIVES_RELOAD");
  await unchangedSale(baseline);
}

async function cachedSale(page, id) {
  return page.evaluate((saleId) => Object.entries(localStorage).filter(([key]) => key.startsWith("optical-pos-sale-v2:"))
    .map(([, value]) => JSON.parse(value)).find((sale) => sale.id === saleId), id);
}
async function invoiceBrand(page, state) {
  const article = page.locator(".invoice-page");
  await article.waitFor({ state: "visible" });
  const image = article.locator(`.invoice-brand-strip img[data-logo-id="${state.brand.id}"]`);
  await image.waitFor({ state: "visible" });
  equal(await article.locator(".invoice-brand-strip img").count(), 1, "ONLY_SELECTED_SYNTHETIC_BRAND_RENDERED");
  equal(await article.locator("img").count(), 1, "SYNTHETIC_BRAND_IS_ONLY_INVOICE_IMAGE");
  equal(await image.getAttribute("src"), state.brand.data_url, "BRAND_IMAGE_SOURCE_RETAINED");
  check(await image.evaluate(async (node) => { await node.decode(); return node.complete && node.naturalWidth === 120 && node.naturalHeight === 32; }), "BRAND_IMAGE_DECODES");
  const text = (await article.innerText()).toLocaleLowerCase("en-IN");
  for (const term of [state.baseline.invoice_no, state.category.name, state.lens.name, "Prescription", "Payments", biller.name]) check(text.includes(term.toLocaleLowerCase("en-IN")), "INVOICE_SNAPSHOT_CONTENT_REMAINS_RENDERED");
  equal(await cachedSale(page, state.baseline.id), state.baseline, "COMPLETE_CACHED_INVOICE_PAYMENT_RX_UNCHANGED");
  await noOverflow(page);
}
async function serviceWorkerControls(page) {
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), undefined, { timeout: 15000 });
}
async function inspectBrandPdf(page) {
  check(pdfjs, "PDFJS_PARSER_REQUIRED");
  const bytes = await bounded(page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false }), 20000, "PDF_GENERATION_TIMEOUT");
  check(bytes.subarray(0, 5).toString("ascii") === "%PDF-", "ACTUAL_PDF_BYTES");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, disableFontFace: true, verbosity: 0 });
  let pdf;
  try {
    pdf = await bounded(task.promise, 15000, "PDF_PARSE_TIMEOUT");
    let paints = 0;
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await bounded(pdf.getPage(index), 8000, "PDF_PAGE_TIMEOUT");
      const operators = await bounded(page.getOperatorList(), 8000, "PDF_OPERATORS_TIMEOUT");
      paints += operators.fnArray.filter((op) => [pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageXObjectRepeat, pdfjs.OPS.paintImageMaskXObject].filter(Number.isInteger).includes(op)).length;
    }
    // The temporary shop has no shop logo, and the cash invoice has no QR.
    // Its sole rendered image is the selected synthetic brand strip above.
    check(paints > 0, "PDF_ACTUALLY_PAINTS_BRAND_IMAGE");
    return { pages: pdf.numPages, imagePaintOperations: paints, onlyInvoiceImageIsSyntheticBrand: true, inMemoryOnly: true };
  } finally { await bounded(pdf ? pdf.destroy() : task.destroy(), 5000, "PDF_DESTROY_TIMEOUT"); }
}
async function invoiceChecks(page, context, width, state, phase) {
  const online = await record(width, `${phase}: invoice brand online and complete cache`, async () => {
    const responses = await Promise.all([
      page.waitForResponse((entry) => matches(entry, "GET", `/api/sales/${state.baseline.id}`)),
      page.waitForResponse((entry) => matches(entry, "GET", kinds.brand.path)),
      page.goto(`${base}/invoice/${state.baseline.id}`)
    ]);
    for (const response of responses.slice(0, 2)) equal(response.status(), 200, "ONLINE_INVOICE_AND_BRAND_LOADED_FROM_SERVER");
    const expectedActive = phase === "before removal" && state.brandStartedActive;
    await page.waitForFunction(({ id, active }) => Object.entries(localStorage).filter(([key]) => key.startsWith("optical-pos-brand-logos:"))
      .some(([, value]) => JSON.parse(value).brand_logos.some((logo) => logo.id === id && logo.active === active)), { id: state.brand.id, active: expectedActive });
    await invoiceBrand(page, state);
    const cache = await page.evaluate((id) => Object.entries(localStorage).filter(([key]) => key.startsWith("optical-pos-brand-logos:"))
      .map(([, value]) => JSON.parse(value)).flatMap((entry) => entry.brand_logos).find((logo) => logo.id === id), state.brand.id);
    check(cache?.data_url === state.brand.data_url && cache.active === expectedActive, "BRAND_CACHE_MATCHES_LIVE_VISIBILITY");
    return { decodedSelectedBrand: true, completeSaleCacheMatchesApi: true, noOverflow: true };
  });
  if (!online) { skip(width, `${phase}: offline invoice brand`, "ONLINE_INVOICE_PREREQUISITE_FAILED"); return; }
  if (pdfjs) await record(width, `${phase}: brand PDF image paint`, () => inspectBrandPdf(page));
  else skip(width, `${phase}: brand PDF image paint`, "READINESS_PDFJS_MODULE_NOT_PROVIDED");
  await record(width, `${phase}: cached offline invoice reload`, async () => {
    try {
      await serviceWorkerControls(page);
      await context.setOffline(true);
      await page.reload();
      check(await page.evaluate(() => !navigator.onLine), "BROWSER_REALLY_OFFLINE");
      await invoiceBrand(page, state);
      if (pdfjs) await inspectBrandPdf(page);
      return { actualOfflineReload: true, brandDecodedFromCache: true, completeInvoicePaymentRxCacheUnchanged: true, pdfImagePaint: Boolean(pdfjs) };
    } finally { await context.setOffline(false); }
  });
}

async function readDraft(page) {
  return page.evaluate(({ userId, shopId }) => JSON.parse(localStorage.getItem(`optical-pos-sale-draft-v2:${encodeURIComponent(userId)}:${encodeURIComponent(shopId)}`) ?? "null"), { userId: actor.id, shopId: shop.id });
}
async function draftChoice(page, selected, expectedStep) {
  await page.waitForFunction(({ userId, shopId, selected, expectedStep }) => {
    const stored = JSON.parse(localStorage.getItem(`optical-pos-sale-draft-v2:${encodeURIComponent(userId)}:${encodeURIComponent(shopId)}`) ?? "null");
    return stored?.draft && (selected === null ? !stored.draft.billed_by_user_id : stored.draft.billed_by_user_id === selected) && stored.step === expectedStep;
  }, { userId: actor.id, shopId: shop.id, selected, expectedStep });
  const saved = await readDraft(page);
  check(saved?.draft?.shop_id === shop.id, "DRAFT_IS_SCOPED_TO_TEMPORARY_SHOP");
  return saved;
}
async function billedByChecks(page, context, width) {
  await page.goto(`${base}/`);
  await page.getByLabel("Change shop", { exact: true }).selectOption(shop.id);
  const eligible = (await api("GET", `/api/users/billers?shop_id=${encodeURIComponent(shop.id)}`)).billers;
  check(eligible.length >= 2 && eligible.some((entry) => entry.id === actor.id) && eligible.some((entry) => entry.id === biller.id), "MULTIPLE_ELIGIBLE_BILLERS_PREREQUISITE");
  await page.getByRole("button", { name: "New sale", exact: true }).click();
  const select = page.getByLabel("Billed by", { exact: true });
  await select.waitFor();
  await page.waitForFunction((id) => [...document.querySelectorAll("select option")].some((option) => option.value === id), biller.id);
  check(await select.isVisible() && await select.isEnabled(), "BILLED_BY_VISIBLE_ON_CUSTOMER_STEP");
  equal(await select.inputValue(), "", "MULTIPLE_BILLERS_REQUIRE_EXPLICIT_CUSTOMER_CHOICE");
  const optionIds = await select.locator("option").evaluateAll((options) => options.map((option) => option.value).filter(Boolean).sort());
  equal(optionIds, eligible.map((entry) => entry.id).sort(), "DROPDOWN_MATCHES_ELIGIBLE_API_USERS");
  await draftChoice(page, null, "customer");
  await noOverflow(page);
  await page.getByLabel("Search name or phone", { exact: true }).fill(customer.name);
  await page.getByText(customer.name, { exact: true }).first().click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Add item", exact: true });
  await editor.locator('button[aria-haspopup="dialog"]').first().click();
  const picker = page.getByRole("dialog", { name: "Category", exact: true });
  await picker.getByRole("searchbox").fill(draftCategory.name);
  await picker.getByRole("option", { name: draftCategory.name, exact: true }).click();
  await editor.locator("label").filter({ hasText: "Price" }).locator("input").fill("19.75");
  await editor.getByRole("button", { name: "Add item", exact: true }).click();
  await editor.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("heading", { name: "Payment", exact: true }).waitFor();
  check(await select.isVisible(), "BILLED_BY_VISIBLE_ON_PAYMENT_STEP");
  equal(await select.inputValue(), "", "MULTIPLE_BILLERS_REQUIRE_EXPLICIT_PAYMENT_CHOICE");
  await page.getByRole("button", { name: "Advance", exact: true }).click();
  await page.getByLabel("Amount (₹)", { exact: true }).fill("0");
  const posts = [];
  const observe = (request) => { if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sales") posts.push(true); };
  page.on("request", observe);
  try {
    await dismissToast(page);
    await page.getByRole("button", { name: "Save as unpaid", exact: true }).click();
    await toastEquals(page, "Choose an active billed-by user.");
    equal(posts.length, 0, "UNSELECTED_BILLER_CANNOT_SUBMIT_SALE");
  } finally { page.off("request", observe); }
  await select.selectOption(actor.id);
  await draftChoice(page, actor.id, "payment");
  await select.selectOption(biller.id);
  const chosen = await draftChoice(page, biller.id, "payment");
  check(chosen.draft.customer?.id === customer.id && chosen.draft.items.length === 1, "PERSISTED_DRAFT_HAS_REAL_CUSTOMER_AND_ITEM");
  await page.reload();
  await select.waitFor();
  await page.waitForFunction((id) => [...document.querySelectorAll("select")].some((control) => control.value === id), biller.id);
  equal(await select.inputValue(), biller.id, "CHANGED_BILLER_SURVIVES_ONLINE_RELOAD");
  const reloaded = await draftChoice(page, biller.id, "payment");
  equal(reloaded.draft.id, chosen.draft.id, "ONLINE_RELOAD_RETAINS_DRAFT_ID");
  await page.waitForFunction(({ userId, shopId, expected }) => {
    const cached = JSON.parse(localStorage.getItem(`optical-pos-billers-v1:${encodeURIComponent(userId)}:${encodeURIComponent(shopId)}`) ?? "null");
    return cached?.billers && JSON.stringify(cached.billers.map((entry) => entry.id).sort()) === JSON.stringify(expected);
  }, { userId: actor.id, shopId: shop.id, expected: optionIds });
  try {
    await serviceWorkerControls(page);
    await context.setOffline(true);
    await page.reload();
    await select.waitFor();
    await page.waitForFunction((id) => [...document.querySelectorAll("select")].some((control) => control.value === id), biller.id);
    equal(await select.inputValue(), biller.id, "CHANGED_BILLER_SURVIVES_OFFLINE_RELOAD");
    check(await page.evaluate(() => !navigator.onLine), "BILLED_BY_RELOAD_REALLY_OFFLINE");
    equal(await select.locator("option").evaluateAll((options) => options.map((option) => option.value).filter(Boolean).sort()), optionIds, "OFFLINE_ELIGIBLE_BILLER_LIST_COMES_FROM_CACHE");
    const offline = await draftChoice(page, biller.id, "payment");
    equal(offline.draft.id, chosen.draft.id, "OFFLINE_RELOAD_RETAINS_DRAFT_ID");
    equal(offline.draft.items, chosen.draft.items, "OFFLINE_RELOAD_RETAINS_DRAFT_ITEMS");
    await noOverflow(page);
  } finally { await context.setOffline(false); }
  return { customerAndPaymentVisible: true, explicitChoiceRequired: true, unselectedSubmitBlocked: true, changedToDifferentEligibleUser: true, persistedDraftInspected: true, onlineReload: true, offlineReload: true, noOverflow: true };
}

async function runWidth(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "allow", acceptDownloads: false });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000); page.setDefaultNavigationTimeout(15000);
    const state = { date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()) };
    if (!await record(width, "synthetic admin login and temporary shop", () => login(page))) return;
    const formsOk = await record(width, "compact mounted add category and lens forms", () => addForms(page, width, state));
    const referenceOk = formsOk && await record(width, "API sale reference with invoice/payment/Rx baseline", () => makeReference(page, state));
    // The reference is initially hidden, so one free active slot is sufficient.
    // Compare the complete baseline after unused removals as well as used ones.
    for (const kind of ["category", "lens", "brand"]) await unusedCases(page, width, kind, state.baseline);
    if (referenceOk) {
      if (await hasBrandSlot()) await record(width, "activate owned referenced brand before removal", async () => {
        requireOwned(state.brand);
        await api("PATCH", kinds.brand.path, { id: state.brand.id, active: true });
        check((await list("brand")).some((entry) => entry.id === state.brand.id && entry.active), "REFERENCED_BRAND_ACTIVE_BEFORE_REMOVAL");
        state.brandStartedActive = true;
        await unchangedSale(state.baseline);
        return { activeBeforeRemoval: true, completeInvoicePaymentRxUnchanged: true };
      });
      await invoiceChecks(page, context, width, state, "before removal");
      for (const kind of ["category", "lens", "brand"]) {
        const item = state[kind];
        if (kind === "brand" && !state.brandStartedActive) skip(width, "brand: referenced active becomes hidden", "ACTIVE_BRAND_CAP_FULL_REFERENCE_STARTED_HIDDEN");
        await record(width, `${kind}: referenced cancel, live hide and repeated hidden removal`, async () => {
          await openSettings(page, kind);
          await cancelRemoval(page, kind, item, state.baseline);
          await remove(page, kind, item, "hidden", state.baseline);
          await cancelRemoval(page, kind, item, state.baseline);
          await remove(page, kind, item, "hidden", state.baseline);
          return { outcome: "hidden", repeatOutcome: "hidden", confirmationNames: true, cancel: true, actualServerMessageToasts: true, bothActionFilteredEntityAudits: true, completeInvoicePaymentRxUnchanged: true, initiallyActive: kind !== "brand" || state.brandStartedActive };
        });
        await record(width, `${kind}: hidden admin manageability and reload`, async () => {
          await openSettings(page, kind);
          await hiddenManageability(page, kind, item, state.baseline);
          return { remainsManagedAfterReload: true, realEdit: kind === "brand" ? "rename" : "show then hide", completeInvoicePaymentRxUnchanged: true };
        });
      }
      await invoiceChecks(page, context, width, state, "after removal");
      await record(width, "final full invoice snapshot/payment/Rx equality", async () => { await unchangedSale(state.baseline); return { entireApiResponseCompared: true }; });
    } else {
      skip(width, "referenced removals and invoice brand rendering", "FORM_OR_REFERENCE_SETUP_FAILED");
    }
    await record(width, "billed-by explicit choice and persistent online/offline draft", () => billedByChecks(page, context, width));
  } finally { await bounded(context.close(), 8000, "CONTEXT_CLEANUP_TIMEOUT"); }
}

async function cleanup() {
  // Cleanup touches only IDs created by this script. Issued synthetic invoices and
  // their dependencies remain in the parent's disposable DB, hidden/archived.
  if (!apiReady) return;
  const cleanupAbort = new AbortController();
  const timer = setTimeout(() => cleanupAbort.abort(), 20000);
  globalThis.fetch = (input, init = {}) => originalFetch(input, { ...init, signal: AbortSignal.any([cleanupAbort.signal, AbortSignal.timeout(3000), ...(init.signal ? [init.signal] : [])]) });
  let failed = 0, deleted = 0, hidden = 0, userDeactivated = false, shopArchived = false;
  try {
    for (const { kind, row, referenced } of owned.values()) {
      if (cleanupAbort.signal.aborted) { failed++; break; }
      try {
        requireOwned(row);
        if (referenced) {
          const response = await apiResult("PATCH", kinds[kind].path, { id: row.id, active: false });
          check(response.status === 200, "CLEANUP_HIDE_STATUS"); hidden++;
        } else {
          const response = await apiResult("DELETE", `${kinds[kind].path}/${row.id}`);
          check([200, 404].includes(response.status), "CLEANUP_DELETE_STATUS"); deleted++;
        }
      } catch { failed++; }
    }
    if (biller) {
      try { await api("PATCH", "/api/users", { id: biller.id, active: false }); userDeactivated = true; } catch { failed++; }
    }
    if (shop) {
      try { await api("PATCH", "/api/shops", { id: shop.id, active: false }); shopArchived = true; } catch { failed++; }
    }
    results.push({ width: null, name: "temporary resource cleanup", result: failed ? "FAIL" : "PASS", evidence: { unusedItemsAbsent: deleted, referencedItemsHidden: hidden, temporaryUserDeactivated: userDeactivated, temporaryShopArchived: shopArchived, failures: failed, issuedSyntheticInvoicesRetainedInDisposableDb: true } });
  } finally { clearTimeout(timer); }
}

const watchdog = setTimeout(() => {
  expired = true; runAbort.abort();
  if (browser && !closing) void browser.close().catch(() => undefined);
}, timeoutMs);
try {
  globalThis.fetch = (input, init = {}) => originalFetch(input, { ...init, signal: AbortSignal.any([runAbort.signal, AbortSignal.timeout(10000), ...(init.signal ? [init.signal] : [])]) });
  ({ base, fixture, api, apiResult, loginApi } = await bounded(import("./readiness-client.mjs"), 10000, "FIXTURE_IMPORT_TIMEOUT"));
  check(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "LOCAL_SYNTHETIC_FIXTURE_REQUIRED");
  await loginApi(); apiReady = true;
  actor = (await api("GET", "/api/auth/me")).user;
  check(actor.role === "admin", "SYNTHETIC_ADMIN_REQUIRED");
  for (const kind of Object.keys(kinds)) for (const item of await list(kind)) sharedIds.add(item.id);
  if (process.env.READINESS_PDFJS_MODULE) {
    // Optional parser initialization sometimes logs platform-polyfill warnings.
    // Discard diagnostic text rather than mixing it with the JSON or saving it.
    const log = console.log, warn = console.warn;
    try {
      console.log = () => undefined; console.warn = () => undefined;
      pdfjs = await bounded(import(pathToFileURL(process.env.READINESS_PDFJS_MODULE).href), 15000, "PDFJS_IMPORT_TIMEOUT");
      check(typeof pdfjs.getDocument === "function" && pdfjs.OPS, "PDFJS_PARSER_EXPORTS_REQUIRED");
    } finally { console.log = log; console.warn = warn; }
  }
  shop = await api("POST", "/api/shops", { name: uniqueName("Shop"), invoice_prefix: "POL", invoice_format: "{PREFIX}/{FY}/{SEQ4}", paper_format: "5X7" });
  customer = await api("POST", "/api/customers", { name: uniqueName("Customer"), phone: `9${BigInt(`0x${randomBytes(6).toString("hex")}`).toString().slice(-9).padStart(9, "0")}` });
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  prescription = await api("POST", `/api/customers/${customer.id}/prescriptions`, {
    rx_date: date, r_sph: 1.25, r_cyl: -0.5, r_axis: 90, r_add: 1.5,
    l_sph: -1.25, l_cyl: -0.75, l_axis: 85, l_add: 1.25, pd_total: 62, r_pd: 31, l_pd: 31,
    r_prism: "1", r_base: "IN", l_prism: "1", l_base: "OUT", r_va: "6/6", l_va: "6/9",
    purpose: "Distance", doctor_name: "Synthetic Doctor", notes: "Synthetic complete prescription"
  });
  biller = await api("POST", "/api/users", { name: uniqueName("Biller"), username: `polish-${randomBytes(8).toString("hex")}`, password: `P-${randomUUID()}`, role: "shopkeeper", shop_ids: [shop.id] });
  draftCategory = await createItem("category");
  browser = await chromium.launch({ headless: true, timeout: 20000 });
  for (const width of widths) {
    if (expired) break;
    await record(width, "viewport flow completed", () => runWidth(width));
  }
} catch (error) {
  results.push({ width: null, name: "runner setup or deadline", result: "FAIL", code: expired ? "RUN_TIMEOUT" : error instanceof CheckFailure ? error.code : "SETUP_FAILED" });
} finally {
  clearTimeout(watchdog);
  closing = true;
  if (browser) {
    try { await bounded(browser.close(), 8000, "BROWSER_CLEANUP_TIMEOUT"); }
    catch { results.push({ width: null, name: "browser cleanup", result: "FAIL", code: "BROWSER_CLEANUP_FAILED" }); }
  }
  try { await cleanup(); }
  catch { results.push({ width: null, name: "temporary resource cleanup", result: "FAIL", code: "CLEANUP_FAILED" }); }
  globalThis.fetch = originalFetch;
}

for (const width of widths) if (!results.some((entry) => entry.width === width)) skip(width, "viewport flow", "RUNNER_SETUP_OR_DEADLINE_PREVENTED_EXECUTION");
const failed = results.filter((entry) => entry.result === "FAIL").length;
const notTested = results.filter((entry) => entry.result === "NOT TESTED").length;
const summary = {
  ok: failed === 0 && notTested === 0,
  status: failed ? "FAIL" : notTested ? "INCOMPLETE" : "PASS",
  widths, timeoutMs, elapsedMs: Date.now() - startedAt,
  counts: { passed: results.filter((entry) => entry.result === "PASS").length, failed, notTested },
  privacy: { syntheticOnly: true, screenshots: false, recordings: false, traces: false, payloadFiles: false, privateValuesInSummary: false },
  scope: { legacyPrintingAndShare: "PARENT_RUNNER", pdfCheck: "IN_MEMORY_BRAND_IMAGE_PAINT", audit: "ACTION_FILTER_PAGINATION_THEN_EXACT_ENTITY_ID" },
  results
};
console.log(JSON.stringify(summary, null, 2));
if (!summary.ok) process.exitCode = 1;
