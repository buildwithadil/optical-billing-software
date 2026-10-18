import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { api, fixture, loginApi } from "./readiness-client.mjs";
await loginApi();
assert.ok(process.env.READINESS_DB_PATH, "Provide isolated local D1 persistence directory");
const execute = promisify(execFile);
// Keep the event loop responsive so expired HTTP keep-alive sockets are processed.
async function sql(statement) {
  const { stdout } = await execute("npx", ["--no-install", "wrangler", "d1", "execute", "DB", "--local", ...(process.env.READINESS_WRANGLER_CONFIG ? ["--config", process.env.READINESS_WRANGLER_CONFIG] : []), "--persist-to", process.env.READINESS_DB_PATH, "--command", statement, "--json"], { encoding: "utf8" });
  return JSON.parse(stdout)[0].results;
}
const shop = await api("POST", "/api/shops", { name: "Delete cleanup probe", invoice_prefix: "DCP", invoice_format: "{PREFIX}/{FY}/{SEQ4}" });
assert.match(shop.id, /^[a-f0-9-]{36}$/);
const user = (await api("GET", "/api/users")).users.find((entry) => entry.username === fixture.keeperUsername);
await api("PUT", `/api/users/${user.id}/shops`, { shop_ids: [fixture.gst.id, shop.id] });
await sql(`INSERT INTO invoice_counters(shop_id, fy, last_seq) VALUES ('${shop.id}', '26-27', 0)`);
const before = await sql(`SELECT id FROM audit_log WHERE shop_id = '${shop.id}'`);
assert.ok(before.length > 0);
await api("DELETE", `/api/shops/${shop.id}`);
for (const table of ["user_shops", "invoice_counters"]) assert.equal((await sql(`SELECT COUNT(*) AS n FROM ${table} WHERE shop_id = '${shop.id}'`))[0].n, 0);
assert.equal((await sql(`SELECT COUNT(*) AS n FROM shops WHERE id = '${shop.id}'`))[0].n, 0);
const audit = await sql(`SELECT id, shop_id, action FROM audit_log WHERE entity_id = '${shop.id}'`);
assert.ok(audit.some((row) => row.action === "shop.delete"), "Deletion audit recorded");
assert.ok(before.every((old) => audit.some((row) => row.id === old.id)), "Shop deletion erased earlier audit history");
assert.ok(audit.every((row) => row.shop_id === null));
console.log(JSON.stringify({ ok: true, cleaned: ["shops", "user_shops", "invoice_counters"], auditPreserved: true, deletionAudit: true }));
