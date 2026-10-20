import { BlazeRequest } from "blazefw";
import { afterEach, describe, expect, test, vi } from "vitest";
// @ts-expect-error Node 26 built-in used only by Vitest; the app has no Node type dependency.
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error Node 26 built-in used only by Vitest; the app has no Node type dependency.
import { readFileSync } from "node:fs";
import worker from "../index";
import { sha256Hex } from "../lib/crypto";
import type { AuthUser, Role } from "../lib/session";
import type { Env } from "../types";
import { listBillers } from "./users";

const shopId = "00000000-0000-4000-8000-000000000001";
const otherShopId = "00000000-0000-4000-8000-000000000002";
const actorId = "00000000-0000-4000-8000-000000000003";
const billerId = "00000000-0000-4000-8000-000000000004";
const adminId = "00000000-0000-4000-8000-000000000005";
const inactiveId = "00000000-0000-4000-8000-000000000006";
const unassignedId = "00000000-0000-4000-8000-000000000007";
const missingId = "00000000-0000-4000-8000-000000000008";
const customerId = "00000000-0000-4000-8000-000000000009";
const saleId = "00000000-0000-4000-8000-000000000010";
const paymentId = "00000000-0000-4000-8000-000000000011";
const inactiveAdminId = "00000000-0000-4000-8000-000000000012";

const actor: AuthUser = { id: actorId, username: "cashier", name: "Zoe Cashier", role: "shopkeeper" };
const biller: AuthUser = { id: billerId, username: "biller", name: "Bea Biller", role: "shopkeeper" };
const admin: AuthUser = { id: adminId, username: "admin", name: "Ada Admin", role: "admin" };
const otherBiller: AuthUser = { id: unassignedId, username: "other", name: "Cal Other", role: "shopkeeper" };
const publicBiller = ({ id, name, role }: AuthUser) => ({ id, name, role });
const origin = "https://example.test";

interface MockStatement {
  sql: string;
  values: unknown[];
  bind(...values: unknown[]): MockStatement;
  first(): Promise<unknown>;
  all(): Promise<unknown>;
  run(): Promise<unknown>;
}

const closeDatabases: Array<() => void> = [];
afterEach(() => {
  for (const close of closeDatabases.splice(0)) close();
});

async function database(role: Role = "shopkeeper") {
  // Execute the real SQL against the migrated schema rather than duplicating
  // biller eligibility or sale persistence rules in the mock.
  const sqlite = new DatabaseSync(":memory:");
  closeDatabases.push(() => sqlite.close());
  for (const name of [
    "0001_init.sql", "0002_phase8_indexes.sql", "0003_final_fixes.sql", "0004_invoice_v2.sql",
    "0005_phone2.sql", "0006_perf.sql", "0007_logo_assets.sql", "0008_customer_search.sql"
  ]) {
    sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, (import.meta as ImportMeta & { url: string }).url), "utf8"));
  }

  const at = new Date().toISOString();
  for (const [id, name, prefix] of [[shopId, "Main Shop", "MAIN"], [otherShopId, "Other Shop", "OTHER"]]) {
    sqlite.prepare("INSERT INTO shops (id, name, invoice_prefix, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, name, prefix, at, at);
  }
  for (const user of [
    { ...actor, active: 1 }, { ...biller, active: 1 }, { ...admin, active: 1 }, { ...otherBiller, active: 1 },
    { id: inactiveId, username: "inactive", name: "Inactive Biller", role: "shopkeeper", active: 0 },
    { id: inactiveAdminId, username: "inactive.admin", name: "Inactive Admin", role: "admin", active: 0 }
  ]) {
    sqlite.prepare("INSERT INTO users (id, username, name, role, active, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(user.id, user.username, user.name, user.role, user.active, "private-password-hash", at);
  }
  for (const [userId, assignedShopId] of [[actorId, shopId], [billerId, shopId], [inactiveId, shopId], [unassignedId, otherShopId]]) {
    sqlite.prepare("INSERT INTO user_shops (user_id, shop_id) VALUES (?, ?)").run(userId, assignedShopId);
  }
  sqlite.prepare("INSERT INTO customers (id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .run(customerId, "Asha Customer", "9876543210", at, at);
  const token = "biller-test-session";
  const sessionUser = role === "admin" ? admin : actor;
  sqlite.prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(await sha256Hex(token), sessionUser.id, at, at, "2999-01-01T00:00:00.000Z");

  const execute = (statement: Pick<MockStatement, "sql" | "values">) => ({
    success: true,
    results: sqlite.prepare(statement.sql).all(...statement.values),
    meta: {}
  });
  const first = vi.fn(async (sql: string, values: unknown[]) => sqlite.prepare(sql).get(...values) ?? null);
  const all = vi.fn(async (sql: string, values: unknown[]) => execute({ sql, values }));
  const run = vi.fn(async (sql: string, values: unknown[]) => {
    const result = sqlite.prepare(sql).run(...values);
    return { success: true, results: [], meta: { changes: Number(result.changes) } };
  });
  const prepare = vi.fn((sql: string): MockStatement => {
    const statement: MockStatement = {
      sql,
      values: [],
      bind(...values) { statement.values = values; return statement; },
      first() { return first(sql, statement.values); },
      all() { return all(sql, statement.values); },
      run() { return run(sql, statement.values); }
    };
    return statement;
  });
  const batch = vi.fn(async (statements: MockStatement[]) => {
    sqlite.exec("BEGIN");
    try {
      const results = statements.map(execute);
      sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  });
  const env: Env = { DB: { prepare, batch } as unknown as D1Database };
  return { sqlite, env, first, all, run, prepare, batch, cookie: `optical_session=${token}` };
}

function request(db: { env: Env; cookie: string }, path: string, body?: unknown, authenticated = true) {
  return worker.fetch(new Request(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(authenticated ? { Cookie: db.cookie } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  }), db.env, {} as ExecutionContext);
}

function saleInput(fields: Record<string, unknown> = {}) {
  return {
    id: saleId,
    shop_id: shopId,
    customer_id: customerId,
    logo_ids: [],
    items: [{ category_name: "Frame", qty: 1, unit_price_paise: 1000 }],
    discount: { type: "amount", amount_paise: 0 },
    ...fields
  };
}

describe("GET /api/users/billers", () => {
  test("the exported handler requires an authenticated actor before querying", async () => {
    const db = await database();
    const req = new BlazeRequest(new Request(`${origin}/api/users/billers?shop_id=${shopId}`), db.env, {} as ExecutionContext);
    const res = { json: vi.fn() };
    await expect(listBillers(req, res as never, (() => undefined) as never)).rejects.toMatchObject({
      status: 401, meta: { code: "UNAUTHORIZED" }
    });
    expect(db.prepare).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  test("the worker route requires a session", async () => {
    const db = await database();
    const response = await request(db, `/api/users/billers?shop_id=${shopId}`, undefined, false);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ code: "UNAUTHORIZED" });
    expect(db.prepare).not.toHaveBeenCalled();
  });

  test.each([undefined, "", "not-a-uuid", `${shopId}' OR 1=1 --`])("rejects invalid shop_id %j before shop or user queries", async (value) => {
    const db = await database();
    const query = value === undefined ? "" : `?shop_id=${encodeURIComponent(value)}`;
    const response = await request(db, `/api/users/billers${query}`);
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ code: "VALIDATION", fields: { shop_id: expect.any(String) } });
    expect(db.first).toHaveBeenCalledOnce();
    expect(db.first.mock.calls[0]?.[0]).toContain("FROM sessions AS s");
    expect(db.all).not.toHaveBeenCalled();
  });

  test("denies a shopkeeper access to an unassigned shop without listing users", async () => {
    const db = await database();
    const response = await request(db, `/api/users/billers?shop_id=${otherShopId}`);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "SHOP_ACCESS_DENIED" });
    expect(db.first).toHaveBeenLastCalledWith(expect.stringContaining("access.user_id = ?"), [otherShopId, actorId]);
    expect(db.all).not.toHaveBeenCalled();
  });

  test.each(["admin", "shopkeeper"] as const)("denies an inactive shop to a %s", async (role) => {
    const db = await database(role);
    db.sqlite.prepare("UPDATE shops SET active = 0 WHERE id = ?").run(shopId);
    const response = await request(db, `/api/users/billers?shop_id=${shopId}`);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "SHOP_ACCESS_DENIED" });
    expect(db.all).not.toHaveBeenCalled();
  });

  test("returns only id/name/role for active admins and assigned shopkeepers using bound shop and actor IDs", async () => {
    const db = await database();
    const response = await request(db, `/api/users/billers?shop_id=${shopId}`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ billers: [actor, admin, biller].map(publicBiller) });
    expect(db.first).toHaveBeenLastCalledWith(expect.stringContaining("access.user_id = ?"), [shopId, actorId]);
    expect(db.all).toHaveBeenCalledOnce();
    const [sql, values] = db.all.mock.calls[0]!;
    expect(sql).toMatch(/SELECT\s+u\.id,\s*u\.name,\s*u\.role\s+FROM users AS u/u);
    expect(sql).toContain("u.active = 1");
    expect(sql).toContain("u.role = 'admin' OR EXISTS");
    expect(sql).toContain("assigned.user_id = u.id AND assigned.shop_id = ?");
    expect(sql).toContain("u.id = ?");
    expect(values).toEqual([shopId, actorId]);
    expect(sql).not.toContain(shopId);
    expect(sql).not.toContain(actorId);
  });

  test("allows an admin without an assignment while keeping the biller list scoped to the requested shop", async () => {
    const db = await database("admin");
    const response = await request(db, `/api/users/billers?shop_id=${otherShopId}`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ billers: [admin, otherBiller].map(publicBiller) });
    expect(db.first).toHaveBeenLastCalledWith("SELECT id FROM shops WHERE id = ? AND active = 1", [otherShopId]);
    expect(db.all).toHaveBeenCalledWith(expect.stringContaining("assigned.shop_id = ?"), [otherShopId, adminId]);
  });
});

describe("/api/users remains admin-only", () => {
  test("rejects an unauthenticated request", async () => {
    const db = await database();
    const response = await request(db, "/api/users", undefined, false);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ code: "UNAUTHORIZED" });
    expect(db.all).not.toHaveBeenCalled();
  });

  test("rejects a shopkeeper before listing administrative user details", async () => {
    const db = await database();
    const response = await request(db, "/api/users");
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "INSUFFICIENT_PERMISSIONS" });
    expect(db.all).not.toHaveBeenCalled();
  });

  test("still allows admins to list administrative user details", async () => {
    const db = await database("admin");
    const response = await request(db, "/api/users");
    expect(response.status).toBe(200);
    const body = await response.json() as { users: Array<Record<string, unknown>> };
    expect(body.users).toHaveLength(6);
    expect(body.users).toContainEqual(expect.objectContaining({ id: actorId, username: actor.username, active: true, shop_ids: [shopId] }));
    expect(body.users.every((user) => !Object.hasOwn(user, "password_hash"))).toBe(true);
  });
});

describe("POST /api/sales billed-by selection through the worker", () => {
  test.each(["", "not-a-uuid"])("rejects malformed selected UUID %j", async (selectedId) => {
    const db = await database();
    const response = await request(db, "/api/sales", saleInput({ billed_by_user_id: selectedId }));
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ code: "VALIDATION", fields: { billed_by_user_id: expect.any(String) } });
    expect(db.batch).not.toHaveBeenCalled();
  });

  describe.each(["shopkeeper", "admin"] as const)("when the actor is a %s", (role) => {
    test.each([
      ["inactive assigned shopkeeper", inactiveId],
      ["inactive admin", inactiveAdminId],
      ["shopkeeper assigned only to another shop", unassignedId],
      ["nonexistent user", missingId]
    ])("rejects a selected %s before any sale, payment, audit, or counter write", async (_label, selectedId) => {
      const db = await database(role);
      const response = await request(db, "/api/sales", saleInput({ billed_by_user_id: selectedId }));
      expect(response.status).toBe(422);
      await expect(response.json()).resolves.toMatchObject({ code: "BILLED_BY_NOT_AVAILABLE" });
      expect(db.first).toHaveBeenLastCalledWith(expect.stringContaining("FROM users AS u"), [selectedId, shopId]);
      expect(db.batch).not.toHaveBeenCalled();
      for (const table of ["sales", "sale_items", "payments", "audit_log", "invoice_counters"]) {
        expect(db.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count).toBe(0);
      }
    });
  });

  test.each([biller, admin])("snapshots $name while preserving the authenticated sale, payment, and audit actor", async (selected) => {
    const db = await database();
    const response = await request(db, "/api/sales", saleInput({
      billed_by_user_id: selected.id,
      first_payment: { id: paymentId, method: "cash", amount_paise: 500 }
    }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ id: saleId, created_by: actorId, total_paise: 1000, paid_paise: 500, shop_snapshot: { billed_by: selected.name } });

    const stored = db.sqlite.prepare("SELECT created_by, shop_snapshot FROM sales WHERE id = ?").get(saleId);
    expect(stored.created_by).toBe(actorId);
    expect(JSON.parse(stored.shop_snapshot)).toMatchObject({ billed_by: selected.name });
    expect(db.sqlite.prepare("SELECT received_by FROM payments WHERE id = ?").get(paymentId).received_by).toBe(actorId);
    const audits = db.sqlite.prepare("SELECT user_id, action, meta_json FROM audit_log ORDER BY action").all();
    expect(audits.map((row: { user_id: string; action: string }) => ({ user_id: row.user_id, action: row.action }))).toEqual([
      { user_id: actorId, action: "payment.add" }, { user_id: actorId, action: "sale.create" }
    ]);
    expect(JSON.parse(audits[1].meta_json)).toMatchObject({ billed_by_user_id: selected.id, billed_by_name: selected.name });

    db.sqlite.prepare("UPDATE users SET name = ? WHERE id = ?").run("Renamed Biller", selected.id);
    const readBack = await request(db, `/api/sales/${saleId}`);
    expect(readBack.status).toBe(200);
    await expect(readBack.json()).resolves.toMatchObject({ created_by: actorId, shop_snapshot: { billed_by: selected.name } });
  });

  test.each([
    { label: "omitted", fields: {} },
    { label: "null", fields: { billed_by_user_id: null } }
  ])("defaults a $label selection to the authenticated actor", async ({ fields }) => {
    const db = await database();
    const response = await request(db, "/api/sales", saleInput(fields));
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ created_by: actorId, shop_snapshot: { billed_by: actor.name } });
    const audit = db.sqlite.prepare("SELECT user_id, meta_json FROM audit_log WHERE action = 'sale.create'").get();
    expect(audit.user_id).toBe(actorId);
    expect(JSON.parse(audit.meta_json)).toMatchObject({ billed_by_user_id: actorId, billed_by_name: actor.name });
  });

  test("returns the existing invoice on retry before revalidating a now-deactivated selection", async () => {
    const db = await database();
    const input = saleInput({ billed_by_user_id: billerId });
    const created = await request(db, "/api/sales", input);
    expect(created.status).toBe(201);
    const original = await created.json();
    db.sqlite.prepare("UPDATE users SET active = 0, name = ? WHERE id = ?").run("Deactivated Biller", billerId);
    db.first.mockClear();
    db.batch.mockClear();

    const retried = await request(db, "/api/sales", input);
    expect(retried.status).toBe(200);
    await expect(retried.json()).resolves.toEqual(original);
    expect(db.first.mock.calls.some(([sql]) => sql.includes("FROM users AS u"))).toBe(false);
    expect(db.batch).toHaveBeenCalledOnce();
    expect(db.batch.mock.calls[0]![0].every((statement) => statement.sql.trimStart().startsWith("SELECT"))).toBe(true);
    expect(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sales").get().count).toBe(1);
    expect(db.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log").get().count).toBe(1);
    expect(db.sqlite.prepare("SELECT last_seq FROM invoice_counters WHERE shop_id = ?").get(shopId).last_seq).toBe(1);

    const newSale = await request(db, "/api/sales", { ...input, id: missingId });
    expect(newSale.status).toBe(422);
    await expect(newSale.json()).resolves.toMatchObject({ code: "BILLED_BY_NOT_AVAILABLE" });
  });
});
