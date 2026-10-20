/**
 * Disposable LOCAL release harness (Node 26.0.0, locked project dependencies).
 *
 * Setup:   make install                         # npm ci; network needed once
 * Tests:   make test                            # offline, no installs
 * Build:   make build                           # web build + Wrangler dry-run
 * Local:   SETUP_TOKEN in your shell; make start # new local D1 on every start
 * Release: make release-local                   # tests/typecheck + both DB gates
 *          node scripts/release-local.mjs release # integration gates alone
 *
 * Install Chromium once using the LOCKED local Playwright CLI if absent:
 *   node node_modules/playwright/cli.js install chromium
 * Linux browser system libraries must already be available (or installed in a
 * Dockerfile with the local CLI's `install --with-deps chromium`). No downloads
 * or package installs are attempted by this runner, make test or make build.
 *
 * Optional environment (never use actual application credentials here):
 *   READINESS_PDFJS_MODULE=/existing/pdfjs-dist/legacy/build/pdf.mjs
 *   READINESS_JSQR_MODULE=/existing/jsqr/dist/jsQR.js
 *     Otherwise resolve parsers from project node_modules. Missing parsers are
 *     GAPs with a nonzero release exit, never a claimed full pass. No npm fetch.
 *   RELEASE_TMPDIR=<existing directory outside checkout> (default OS temp)
 *   RELEASE_STEP_TIMEOUT_MS=300000 (each subprocess; startup capped at 60s)
 *   RELEASE_PORT=8787, RELEASE_HOST=127.0.0.1 (start only; host also 0.0.0.0)
 *   RELEASE_ASSETS_DIR=<existing built assets> (start only, e.g. Docker image)
 *   RELEASE_ASSETS_OUT=<new absolute directory outside checkout> (build only)
 *   RELEASE_CASES=fresh,upgraded (release only; default both)
 *     Exports assets after successful dry-run; refuses an existing destination.
 *   SETUP_TOKEN=<private local token> (start only; release always generates one)
 *   PLAYWRIGHT_BROWSERS_PATH=<existing browser cache> (optional)
 *
 * No arbitrary URLs/config/DB paths/CLI passthrough. Every DB command includes
 * --local and an isolated dummy-ID config; main/assets name the staged checkout.
 * The upgrade applies 0001-0007, inserts synthetic historical rows, checks closed
 * setup, applies 0008, compares ALL retained rows (including password hash and
 * snapshot bytes, privately), checks search backfill and closed setup again.
 * Existing readiness-api embeds the matrix. Browser runs 360/768/1280; offline
 * runs unpaid and paid; then security, boundaries, concurrency, validation,
 * search scopes, money and invoice/logo. No screenshots/traces/PDF artifacts.
 * The API probe uses one synthetic client-IP header for its real lockout test,
 * isolating that intentional lockout from later probes without resetting data.
 * Output is a credential-free summary; only pre-secret build diagnostics may be
 * echoed. Temporary vars, credentials, configs, logs, fixtures and D1s are deleted
 * on exit/signals. No Cloudflare login, remote command or deployment is needed.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const root = await realpath(fileURLToPath(new URL("..", import.meta.url)));
const mode = process.argv[2] ?? "release";
if (mode === "--help") {
  console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("*/", 1)[0].slice(3));
  process.exit(0);
}
assert.ok(["build", "start", "release"].includes(mode) && process.argv.length <= 3, "Use build, start, release or --help");
assert.equal(process.versions.node, "26.0.0", "Node 26.0.0 is required (see .nvmrc)");
process.umask(0o077);
const timeout = Number(process.env.RELEASE_STEP_TIMEOUT_MS ?? 300000);
assert.ok(Number.isSafeInteger(timeout) && timeout >= 1000, "Invalid RELEASE_STEP_TIMEOUT_MS");
const inside = (parent, path) => path === parent || path.startsWith(`${parent}${sep}`);
const tempParent = await realpath(process.env.RELEASE_TMPDIR ?? tmpdir());
assert.ok(!inside(root, tempParent), "RELEASE_TMPDIR must be outside the checkout");
const scratch = await mkdtemp(join(tempParent, "optical-release-"));
const workspace = join(scratch, "workspace");
const children = new Set();
const report = [];
let stopping = false;

// Allow-list the environment: do not forward Cloudflare credentials or dev vars.
const env = Object.fromEntries(["PATH", "HOME", "SYSTEMROOT", "WINDIR", "LANG", "LC_ALL", "PLAYWRIGHT_BROWSERS_PATH"]
  .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]));
Object.assign(env, { CI: "true", NO_COLOR: "1", npm_config_offline: "true", npm_config_update_notifier: "false", WRANGLER_SEND_METRICS: "false", TMPDIR: scratch, TMP: scratch, TEMP: scratch });
const wranglerEnv = { ...env, HOME: join(scratch, "home"), XDG_CONFIG_HOME: join(scratch, "home"), XDG_CACHE_HOME: join(scratch, "cache"), WRANGLER_LOG_PATH: join(scratch, "wrangler.log"), CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false" };
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");

function record(check, result, extra = {}) {
  report.push({ check, result, ...extra });
  console.log(JSON.stringify(report.at(-1)));
}
function launch(args, { cwd = workspace, extraEnv = {}, wr = false } = {}) {
  const child = spawn(process.execPath, args, { cwd, env: { ...(wr ? wranglerEnv : env), ...extraEnv }, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
  children.add(child);
  let output = "", diagnostics = "";
  const capture = (chunk) => { output = (output + chunk.toString()).slice(-2_000_000); };
  child.stdout.on("data", capture);
  child.stderr.on("data", (chunk) => { diagnostics = (diagnostics + chunk.toString()).slice(-20000); });
  const done = new Promise((done) => {
    child.once("error", () => done({ code: -1, output: "" }));
    child.once("close", (code) => done({ code, output, diagnostics }));
  });
  return { child, done };
}
function kill(child, signal) {
  try {
    if (process.platform !== "win32") process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch { /* The process group has already exited. */ }
}
async function stop(task) {
  kill(task.child, "SIGTERM");
  let timer;
  await Promise.race([task.done, new Promise((done) => { timer = setTimeout(done, 1500); })]);
  clearTimeout(timer);
  kill(task.child, "SIGKILL");
  await task.done;
  children.delete(task.child);
}
async function run(label, args, options) {
  const task = launch(args, options);
  const timer = setTimeout(() => kill(task.child, "SIGKILL"), timeout);
  const result = await task.done;
  clearTimeout(timer);
  // Reap grandchildren too, including browsers left by an assertion failure.
  kill(task.child, "SIGKILL");
  children.delete(task.child);
  if (result.code !== 0) {
    // These build steps run before credentials exist, in the sanitized staging
    // environment. Never enable diagnostics for Wrangler/readiness/SQL steps.
    if (options?.buildDiagnostics) console.error(result.diagnostics);
    const error = new Error(`${label} failed (exit ${result.code ?? "signal/timeout"}); child output withheld`);
    error.output = result.output;
    throw error;
  }
  return result.output;
}
async function cleanup() {
  for (const child of children) kill(child, "SIGKILL");
  await Promise.all([...children].map((child) => child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((done) => child.once("close", done))));
  await rm(scratch, { recursive: true, force: true });
}
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) process.once(signal, async () => {
  if (stopping) return;
  stopping = true;
  await cleanup();
  process.exit(code);
});

async function stageWorkspace() {
  await mkdir(workspace);
  // Explicit inputs only; never copy .dev.vars, wrangler.toml, local persistence,
  // untracked reset/audit helpers, node_modules contents or release artifacts.
  const excluded = new Set(["node_modules", "dist", ".git", ".wrangler", ".d1", "coverage", "test-results", "playwright-report"]);
  const filter = async (path) => {
    const name = path.split(sep).at(-1);
    if (excluded.has(name) || name.startsWith(".env") || name.startsWith(".dev.vars") || /\.(?:db|sqlite\d?)(?:-|$)|\.(?:log|pdf)$/u.test(name)) return false;
    // Refuse symlinked source inputs that could escape into private local files.
    return !(await lstat(path)).isSymbolicLink();
  };
  for (const path of ["src", "shared", "web", "package.json", "package-lock.json", "tsconfig.json", "tsconfig.base.json", "tailwind.config.cjs", ".nvmrc"])
    await cp(join(root, path), join(workspace, path), { recursive: true, filter });
  await symlink(join(root, "node_modules"), join(workspace, "node_modules"), "dir");
  await mkdir(join(workspace, "scripts"));
  for (const name of await readdir(join(root, "scripts"))) {
    if (/^readiness-[a-z-]+\.mjs$/u.test(name) || name === "measure-logo-snapshot.mjs")
      await cp(join(root, "scripts", name), join(workspace, "scripts", name));
  }
}

const migrationNames = ["0001_init.sql", "0002_phase8_indexes.sql", "0003_final_fixes.sql", "0004_invoice_v2.sql", "0005_phone2.sql", "0006_perf.sql", "0007_logo_assets.sql", "0008_customer_search.sql"];
async function makeCase(name, count, token) {
  const dir = join(scratch, name);
  await mkdir(join(dir, "migrations"), { recursive: true });
  for (const file of migrationNames.slice(0, count)) await cp(join(root, "migrations", file), join(dir, "migrations", file));
  const config = join(dir, "wrangler.json");
  await writeFile(config, JSON.stringify({
    name: "optical-disposable-local", main: join(workspace, "src/index.ts"), compatibility_date: "2026-10-11", send_metrics: false,
    assets: { directory: assets, not_found_handling: "single-page-application", run_worker_first: ["/api/*"] },
    d1_databases: [{ binding: "DB", database_name: "optical-disposable-local", database_id: "00000000-0000-4000-8000-000000000000", migrations_dir: join(dir, "migrations"), remote: false }]
  }));
  if (token) await writeFile(join(dir, ".dev.vars"), `SETUP_TOKEN=${JSON.stringify(token)}\n`, { mode: 0o600 });
  return { name, dir, config, state: join(dir, "state") };
}
function dbArgs(testCase, args) {
  return [wrangler, "d1", ...args, "--local", "--config", testCase.config, "--persist-to", testCase.state];
}
async function migrate(testCase) {
  await run(`${testCase.name}: local migrations`, dbArgs(testCase, ["migrations", "apply", "DB"]), { cwd: testCase.dir, wr: true });
}
async function sql(testCase, command) {
  const output = await run(`${testCase.name}: local SQL`, dbArgs(testCase, ["execute", "DB", "--command", command, "--json"]), { cwd: testCase.dir, wr: true });
  try {
    const entries = JSON.parse(output);
    assert.ok(Array.isArray(entries) && entries.every((entry) => entry.success !== false));
    return entries.flatMap((entry) => entry.results ?? []);
  } catch { throw new Error(`${testCase.name}: invalid local SQL result (private output withheld)`); }
}
async function seedCategories(testCase) {
  const rows = [["Frame", 0], ["Lens", 1], ["Contact lens", 1], ["Sunglasses", 0], ["Accessory", 0], ["Other", 0]]
    .map(([name, rx], index) => `('${randomUUID()}','${name}',${rx},${(index + 1) * 10})`);
  await sql(testCase, `INSERT INTO categories (id,name,requires_rx,sort_order) VALUES ${rows.join(",")}`);
}
async function availablePort(host, port = 0) {
  const server = createServer();
  await new Promise((done, reject) => { server.once("error", reject); server.listen(port, host, done); });
  const chosen = server.address().port;
  await new Promise((done) => server.close(done));
  return chosen;
}
async function start(testCase, host = "127.0.0.1", port = 0) {
  port = await availablePort(host, port);
  const task = launch([wrangler, "dev", "--local", "--config", testCase.config, "--persist-to", testCase.state, "--ip", host, "--port", String(port), "--inspector-port", "0", "--show-interactive-dev-session=false"], { cwd: testCase.dir, wr: true });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + Math.min(timeout, 60000);
  while (Date.now() < deadline) {
    if (task.child.exitCode !== null || task.child.signalCode !== null) break;
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000), redirect: "error" });
      if (response.ok) return { ...task, base };
    } catch { /* Wait for the owned local server. */ }
    await new Promise((done) => setTimeout(done, 200));
  }
  await stop(task);
  throw new Error(`${testCase.name}: local server did not become healthy`);
}
async function closedSetup(base, token) {
  const response = await fetch(`${base}/api/auth/setup`, { signal: AbortSignal.timeout(5000), redirect: "error" });
  assert.equal((await response.json()).open, false, "Existing admin must keep setup closed");
  const rejected = await fetch(`${base}/api/auth/setup`, { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" }, body: JSON.stringify({ username: "replacement-admin", name: "Replacement Admin", password: `A-${randomUUID()}`, setup_token: token }), signal: AbortSignal.timeout(5000), redirect: "error" });
  assert.equal(rejected.status, 404, "Closed setup must reject a valid-token setup request");
}

const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;
async function historicalData(testCase) {
  const { hashPassword } = await import(pathToFileURL(join(workspace, "src/lib/crypto.ts")));
  const password = `Upgrade-${randomUUID()}`;
  const hash = await hashPassword(password);
  const ids = Object.fromEntries(["admin", "shop", "customer", "sale", "item", "payment"].map((key) => [key, randomUUID()]));
  const now = "2020-01-02T03:04:05.000Z";
  const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const shop = { name: "Legacy Optical", phone: "9000000077", invoice_prefix: "OLD", invoice_format: "{PREFIX}/{FY}/{SEQ4}", paper_format: "5X7", gstin: null, logo_data_url: image, billed_by: "Legacy Admin" };
  const customer = { name: "Legacy Customer", phone: "9000000077" };
  // Only generated synthetic values enter this private file; no real DB is read.
  const file = join(testCase.dir, "synthetic-history.sql");
  const q = literal;
  await writeFile(file, `
INSERT INTO users (id,username,name,role,password_hash,created_at) VALUES (${q(ids.admin)},'upgrade-admin','Legacy Admin','admin',${q(hash)},${q(now)});
INSERT INTO shops (id,name,invoice_prefix,created_at,updated_at) VALUES (${q(ids.shop)},'Legacy Optical','OLD',${q(now)},${q(now)});
INSERT INTO customers (id,name,phone,created_by,created_at,updated_at) VALUES (${q(ids.customer)},'Legacy Customer','9000000077',${q(ids.admin)},${q(now)},${q(now)});
INSERT INTO invoice_counters (shop_id,fy,last_seq) VALUES (${q(ids.shop)},'19-20',1);
INSERT INTO sales (id,shop_id,customer_id,fy,seq,invoice_no,subtotal_paise,taxable_paise,total_paise,paid_paise,shop_snapshot,customer_snapshot,created_by,created_at) VALUES (${q(ids.sale)},${q(ids.shop)},${q(ids.customer)},'19-20',1,'OLD/19-20/0001',10000,10000,10000,2000,${q(JSON.stringify(shop))},${q(JSON.stringify(customer))},${q(ids.admin)},${q(now)});
INSERT INTO sale_items (id,sale_id,category_name,name,qty,unit_price_paise,gross_paise,taxable_paise,line_total_paise) VALUES (${q(ids.item)},${q(ids.sale)},'Frame','Legacy frame label',1,10000,10000,10000,10000);
INSERT INTO payments (id,sale_id,kind,method,amount_paise,received_by,received_at) VALUES (${q(ids.payment)},${q(ids.sale)},'advance','cash',2000,${q(ids.admin)},${q(now)});
`, { mode: 0o600 });
  await run("upgrade: synthetic history", dbArgs(testCase, ["execute", "DB", "--file", file]), { cwd: testCase.dir, wr: true });
  await rm(file);
  return { username: "upgrade-admin", password, saleId: ids.sale };
}
async function retainedRows(testCase) {
  const rows = {};
  for (const table of ["users", "customers", "shops", "sales", "sale_items", "payments", "invoice_counters", "categories"])
    rows[table] = await sql(testCase, `SELECT * FROM ${table} ORDER BY 1,2`);
  return rows;
}

async function inventory(testCase) {
  // Read-only inventory of this harness's generated DB, never workspace/remote state.
  const tables = await sql(testCase, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name");
  const counts = {}, dependencies = {};
  for (const { name } of tables) {
    const quoted = `"${name.replaceAll('"', '""')}"`;
    counts[name] = (await sql(testCase, `SELECT COUNT(*) AS count FROM ${quoted}`))[0].count;
    const refs = await sql(testCase, `PRAGMA foreign_key_list(${quoted})`);
    if (refs.length) dependencies[name] = refs.map((ref) => ({ from: ref.from, table: ref.table, to: ref.to, onDelete: ref.on_delete }));
  }
  const users = await sql(testCase, "SELECT role, active, COUNT(*) AS count FROM users GROUP BY role,active ORDER BY role,active");
  const configuration = {
    shops: await sql(testCase, "SELECT name,active,invoice_prefix,paper_format FROM shops ORDER BY name"),
    assignmentCount: counts.user_shops,
    settingsKeys: await sql(testCase, "SELECT key FROM settings ORDER BY key"),
    counters: await sql(testCase, "SELECT s.invoice_prefix,c.fy,c.last_seq,COALESCE(MAX(i.seq),0) AS max_invoice_seq FROM invoice_counters c JOIN shops s ON s.id = c.shop_id LEFT JOIN sales i ON i.shop_id = c.shop_id AND i.fy = c.fy GROUP BY c.shop_id,c.fy ORDER BY s.invoice_prefix,c.fy")
  };
  const foreignKeyViolations = await sql(testCase, "PRAGMA foreign_key_check");
  assert.equal(foreignKeyViolations.length, 0, "Disposable DB foreign keys must remain valid");
  assert.ok(configuration.counters.every((row) => row.last_seq >= row.max_invoice_seq), "Invoice counters must not reuse retained numbers");
  const reconciliation = await sql(testCase, "SELECT COUNT(*) AS mismatches FROM sales s WHERE s.paid_paise <> COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount_paise ELSE p.amount_paise END) FROM payments p WHERE p.sale_id = s.id),0)");
  assert.equal(reconciliation[0].mismatches, 0, "Cached paid totals must match the ledger");
  record(`${testCase.name}: read-only inventory`, "PASS", { counts, users, configuration, dependencies, foreignKeyViolations: 0, ledgerMismatches: 0, resetExecuted: false });
}
async function parser(variable, specifier) {
  try {
    const require = createRequire(join(root, "package.json"));
    const path = process.env[variable] ? resolve(process.env[variable]) : require.resolve(specifier);
    assert.ok((await stat(path)).isFile());
    const module = await import(pathToFileURL(path));
    assert.ok(variable === "READINESS_PDFJS_MODULE" ? typeof module.getDocument === "function" : typeof module.default === "function");
    return path;
  } catch {
    record(variable, "GAP", { reason: "Parser missing or unusable; supply an existing module using the documented environment variable" });
    return undefined;
  }
}
function parseJsonOutput(output) {
  // Some installed PDF parsers emit font/canvas warnings before the final JSON.
  // Accept the complete final JSON document, never a fragment or an inferred pass.
  for (const match of output.matchAll(/^[\[{]/gmu)) {
    try { return JSON.parse(output.slice(match.index)); } catch { /* Next document start. */ }
  }
  throw new Error("Check did not produce a complete JSON result");
}
async function readiness(testCase, server, token, parsers, legacy) {
  const extraEnv = { READINESS_URL: server.base, READINESS_FIXTURE: join(testCase.dir, "fixture.json"), ...parsers,
    ...(legacy ? { READINESS_EXISTING_ADMIN_USERNAME: legacy.username, READINESS_EXISTING_ADMIN_PASSWORD: legacy.password, READINESS_LEGACY_SALE_ID: legacy.saleId } : {}), READINESS_SETUP_TOKEN: token };
  // All six lockout requests still share the same IP and must produce 429.
  // Only that script gets a distinct client identity; no throttle row is reset.
  const apiIsolation = join(testCase.dir, "api-client-isolation.mjs");
  await writeFile(apiIsolation, `
import assert from "node:assert/strict";
const original = globalThis.fetch;
globalThis.fetch = (input, options = {}) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  assert.ok(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname));
  const headers = new Headers(options.headers);
  headers.set("CF-Connecting-IP", "198.18.0.1");
  return original(input, { ...options, headers, redirect: "error" });
};
`, { mode: 0o600 });
  async function probe(name, overrides = {}) {
    const label = `${testCase.name}: ${name}${overrides.READINESS_PAID_RETRY === "1" ? " paid" : ""}`;
    try {
      const output = await run(label, [...(name === "readiness-api" ? ["--import", apiIsolation] : []), join(workspace, "scripts", `${name}.mjs`)], { extraEnv: { ...extraEnv, ...overrides } });
      const result = parseJsonOutput(output);
      const rows = Array.isArray(result) ? result : result.results ?? [];
      assert.ok(Array.isArray(result) ? rows.length > 0 : result.ok === true, "Check must explicitly report success");
      assert.ok(result.ok !== false && !rows.some((row) => row.result === "FAIL"), "Readiness assertions failed");
      if (name === "readiness-api") assert.ok(result.matrixChecks > 0, "API must execute the embedded permission matrix");
      if (name === "readiness-browser") for (const width of [360, 768, 1280]) assert.ok(rows.some((row) => row.name.startsWith(`${width}:`)), `Missing ${width}px browser checks`);
      const gaps = rows.filter((row) => row.result === "NOT TESTED");
      record(label, gaps.length ? "GAP" : "PASS", { ...(rows.length ? { assertions: rows.length } : {}), ...(result.matrixChecks ? { embeddedMatrixChecks: result.matrixChecks } : {}), ...(gaps.length ? { missingAssertions: gaps.map((row) => row.name) } : {}) });
      return true;
    } catch (error) {
      let failures = [];
      try {
        const result = parseJsonOutput(error.output ?? "");
        failures = (Array.isArray(result) ? result : result.results ?? []).filter((row) => row.result === "FAIL").map((row) => ({ name: row.name, detail: row.code ?? row.detail }));
      } catch { /* Keep raw output and all credential-bearing fixture data private. */ }
      record(label, "FAIL", { reason: error.message, ...(failures.length ? { failedAssertions: failures } : {}) });
      return false;
    }
  }
  const apiPassed = await probe("readiness-api");
  if (!apiPassed) {
    record(`${testCase.name}: dependent readiness gates`, "GAP", { reason: "API fixture gate failed" });
    return;
  }
  await probe("readiness-browser"); // Existing script asserts 360, 768 and 1280.
  await probe("readiness-offline");
  await probe("readiness-offline", { READINESS_PAID_RETRY: "1" });
  for (const name of ["security", "boundaries", "concurrency", "validation", "search-scopes", "money"]) await probe(`readiness-${name}`);
  await probe("readiness-polish");
  if (parsers.READINESS_PDFJS_MODULE) await probe("readiness-logo");
  else record(`${testCase.name}: readiness-logo`, "GAP", { reason: "PDF parser required" });
}

let assets;
try {
  await stat(wrangler);
  // Refuse a silently incomplete rehearsal if the migration chain changes.
  const actual = (await readdir(join(root, "migrations"))).filter((name) => name.endsWith(".sql")).sort();
  assert.deepEqual(actual, migrationNames, "Update this harness for the current migration chain");
  if (mode === "start") assert.ok(process.env.SETUP_TOKEN?.trim(), "Set SETUP_TOKEN in the environment before starting");
  await mkdir(wranglerEnv.HOME);
  await stageWorkspace();
  assets = join(workspace, "web/dist");
  if (mode === "start" && process.env.RELEASE_ASSETS_DIR) {
    assets = await realpath(resolve(process.env.RELEASE_ASSETS_DIR));
    await stat(join(assets, "index.html"));
  } else {
    // Same two steps as npm run build:web, using only locked local CLIs.
    await run("Tailwind build", [join(root, "node_modules/tailwindcss/lib/cli.js"), "-c", "tailwind.config.cjs", "-i", "./web/src/styles/input.css", "-o", "./web/src/styles/tailwind.css"], { buildDiagnostics: true });
    await run("Vite build", [join(root, "node_modules/vite/bin/vite.js"), "build", "--config", "web/vite.config.mjs"], { buildDiagnostics: true });
    record("staged web build", "PASS");
  }
  if (mode === "build") {
    const testCase = await makeCase("build", 8);
    await run("isolated Wrangler dry-run", [wrangler, "deploy", "--dry-run", "--config", testCase.config, "--outdir", join(testCase.dir, "bundle")], { cwd: testCase.dir, wr: true });
    record("isolated Wrangler dry-run", "PASS");
    if (process.env.RELEASE_ASSETS_OUT) {
      assert.ok(isAbsolute(process.env.RELEASE_ASSETS_OUT), "RELEASE_ASSETS_OUT must be absolute");
      const out = resolve(process.env.RELEASE_ASSETS_OUT);
      const parent = await realpath(dirname(out));
      assert.ok(!inside(root, join(parent, out.split(sep).at(-1))) && !inside(scratch, parent), "Asset export must be outside checkout and disposable scratch");
      await mkdir(out); // Deliberately refuses an existing destination.
      await cp(assets, out, { recursive: true });
      record("asset export", "PASS");
    }
  } else if (mode === "start") {
    const host = process.env.RELEASE_HOST ?? "127.0.0.1";
    const port = Number(process.env.RELEASE_PORT ?? 8787);
    assert.ok(["127.0.0.1", "0.0.0.0"].includes(host) && Number.isSafeInteger(port) && port > 0 && port <= 65535, "Invalid local host/port");
    const testCase = await makeCase("start", 8, process.env.SETUP_TOKEN);
    await migrate(testCase);
    await seedCategories(testCase);
    const server = await start(testCase, host, port);
    console.log(`Disposable local app: ${server.base} (Ctrl-C to stop and delete state)`);
    await server.done;
    throw new Error("Local Wrangler server exited");
  } else {
    const parsers = {};
    for (const [variable, specifier] of [["READINESS_PDFJS_MODULE", "pdfjs-dist/legacy/build/pdf.mjs"], ["READINESS_JSQR_MODULE", "jsqr/dist/jsQR.js"]]) {
      const path = await parser(variable, specifier);
      if (path) parsers[variable] = path;
    }
    await run("local Playwright Chromium preflight", ["--input-type=module", "-e", 'import { chromium } from "playwright"; const browser = await chromium.launch({ headless: true }); await browser.close();']);
    record("local Playwright Chromium", "PASS");
    const cases = (process.env.RELEASE_CASES ?? "fresh,upgraded").split(",").map((name) => name.trim()).filter(Boolean);
    assert.ok(cases.length > 0 && cases.every((name) => name === "fresh" || name === "upgraded"), "RELEASE_CASES must contain fresh and/or upgraded");
    for (const name of cases) {
      const token = randomBytes(32).toString("base64url");
      const testCase = await makeCase(name, name === "fresh" ? 8 : 7, token);
      let server;
      try {
        await migrate(testCase);
        await seedCategories(testCase);
        let legacy;
        if (name === "upgraded") {
          legacy = await historicalData(testCase);
          const before = await retainedRows(testCase);
          server = await start(testCase);
          await closedSetup(server.base, token);
          await stop(server); server = undefined;
          await cp(join(root, "migrations", migrationNames[7]), join(testCase.dir, "migrations", migrationNames[7]));
          await migrate(testCase);
          const after = await retainedRows(testCase);
          // Boolean assertion avoids printing any password/hash/snapshot diff.
          assert.ok(JSON.stringify(before) === JSON.stringify(after), "0008 changed retained historical rows");
          const tokens = await sql(testCase, "SELECT token,kind FROM customer_search_tokens ORDER BY token");
          assert.ok(JSON.stringify(tokens) === JSON.stringify([{ token: "0077", kind: "phone_last4" }, { token: "9000000077", kind: "phone" }, { token: "customer", kind: "name" }, { token: "legacy", kind: "name" }]), "0008 must backfill historical customer search tokens");
          record("upgraded: 0001-0007 history retained through 0008", "PASS", { adminAndHashUnchanged: true, customerUnchanged: true, invoiceSnapshotsAndLedgerUnchanged: true, searchBackfill: true });
        }
        server = await start(testCase);
        if (legacy) { await closedSetup(server.base, token); record("upgraded: setup remains closed", "PASS"); }
         await readiness(testCase, server, token, parsers, legacy);
         await stop(server); server = undefined;
         await inventory(testCase);
      } catch (error) { record(`${name}: local database gate`, "FAIL", { reason: error.message }); }
      finally { if (server) await stop(server); }
    }
  }
} catch (error) {
  record(mode, "FAIL", { reason: error.message });
} finally {
  await cleanup();
}
const ok = report.every((row) => row.result === "PASS");
console.log(JSON.stringify({ mode, ok, checks: report.length, failures: report.filter((row) => row.result === "FAIL").length, gaps: report.filter((row) => row.result === "GAP").length, temporaryStateDeleted: true }));
if (!ok) process.exitCode = 1;
