import { BlazeRequest, type Handler } from "blazefw";
import { describe, expect, test, vi } from "vitest";
import { createCategory, ensureCategoryNameIndex, patchCategory, removeCategory } from "./categories";
import { createLensName, patchLensName, removeLensName } from "./lens-names";
import { setAuthenticatedUser, type Role } from "../lib/session";
import type { Env } from "../types";

const id = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const actorId = "00000000-0000-4000-8000-000000000003";

function mockDatabase() {
  const first = vi.fn<(sql: string, values: unknown[]) => Promise<unknown>>().mockResolvedValue(null);
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } });
  const prepare = vi.fn((sql: string) => {
    const statement = {
      sql,
      values: [] as unknown[],
      bind(...values: unknown[]) { statement.values = values; return statement; },
      first() { return first(sql, statement.values); },
      run
    };
    return statement;
  });
  const batch = vi.fn().mockResolvedValue([]);
  const env = { DB: { prepare, batch } as unknown as D1Database };
  return { env, first, run, prepare, batch };
}

function response() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

async function invoke(handler: Handler<Env>, env: Env, role: Role, method: "POST" | "PATCH" | "DELETE", body?: unknown, res = response()) {
  const req = new BlazeRequest(new Request("https://example.test/api/catalog", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env, {} as ExecutionContext);
  setAuthenticatedUser(req, { id: actorId, username: "actor", name: "Actor", role });
  await handler(req, res as never, (() => undefined) as never);
  return res;
}

const resources = [
  { entity: "category", create: createCategory, patch: patchCategory, row: { id, name: "Lens", kind: "lens", requires_rx: 0, active: 1, sort_order: 0 }, code: "CATEGORY_NAME_EXISTS", index: true },
  { entity: "lens_name", create: createLensName, patch: patchLensName, row: { id, name: "Clear", active: 1, sort_order: 0 }, code: "LENS_NAME_EXISTS", index: false }
] as const;

describe.each(resources)("$entity API", ({ entity, create, patch, row, code, index }) => {
  test("returns the existing case-insensitive duplicate on POST without creating or auditing", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce({ ...row, active: 0 });
    const res = await invoke(create, db.env, "shopkeeper", "POST", { name: ` ${row.name.toLowerCase()} ` });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ id: row.id, name: row.name, active: false }));
    expect(res.status).not.toHaveBeenCalledWith(201);
    expect(db.first).toHaveBeenCalledWith(expect.stringContaining("name = ? COLLATE NOCASE"), [row.name.toLowerCase()]);
    expect(db.batch).not.toHaveBeenCalled();
  });

  test("returns the existing row when a concurrent POST wins the insert", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(null);
    if (index) db.first.mockResolvedValueOnce({ present: 1 });
    db.first.mockResolvedValueOnce(row);
    db.batch.mockRejectedValueOnce(new Error("name already exists"));
    const res = await invoke(create, db.env, "shopkeeper", "POST", { name: row.name });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ id: row.id }));
    expect(res.status).not.toHaveBeenCalledWith(201);
  });

  test("allows shopkeepers to create a name", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(null);
    if (index) db.first.mockResolvedValueOnce({ present: 1 });
    db.first.mockResolvedValueOnce(row);
    const res = await invoke(create, db.env, "shopkeeper", "POST", { name: row.name });
    expect(res.status).toHaveBeenCalledWith(201);
    const statements = db.batch.mock.calls[0]?.[0] as Array<{ sql: string; values: unknown[] }>;
    expect(statements[1]?.values[3]).toBe(`${entity}.create`);
    if (!index) {
      expect(statements[0]?.sql).toContain("created_by, created_at");
      expect(statements[0]?.values[2]).toBe(actorId);
      expect(statements[0]?.values[3]).toEqual(expect.any(String));
    }
  });

  test("allows a shopkeeper rename", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(row).mockResolvedValueOnce(null);
    if (index) db.first.mockResolvedValueOnce({ present: 1 });
    db.first.mockResolvedValueOnce({ ...row, name: "Renamed" });
    const res = await invoke(patch, db.env, "shopkeeper", "PATCH", { id, name: " Renamed " });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ name: "Renamed" }));
  });

  test.each([{ active: false }, { sort_order: 2 }, { name: "Renamed", active: false }])("denies shopkeeper visibility/order changes: %j", async (fields) => {
    const db = mockDatabase();
    await expect(invoke(patch, db.env, "shopkeeper", "PATCH", { id, ...fields })).rejects.toMatchObject({ status: 403 });
    expect(db.batch).not.toHaveBeenCalled();
  });

  test("rejects a rename to another row's name with 409", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, id: otherId, name: "Taken" });
    await expect(invoke(patch, db.env, "shopkeeper", "PATCH", { id, name: "taken" })).rejects.toMatchObject({ status: 409, meta: { code } });
    expect(db.batch).not.toHaveBeenCalled();
  });

  test("audits every actual rename, hide and reorder in a combined admin PATCH", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(row).mockResolvedValueOnce(null);
    if (index) db.first.mockResolvedValueOnce({ present: 1 });
    db.first.mockResolvedValueOnce({ ...row, name: "Renamed", active: 0, sort_order: 3 });
    await invoke(patch, db.env, "admin", "PATCH", { id, name: "Renamed", active: false, sort_order: 3 });
    const statements = db.batch.mock.calls[0]?.[0] as Array<{ sql: string; values: unknown[] }>;
    const actions = statements.filter((statement) => statement.sql.includes("INSERT INTO audit_log")).map((statement) => statement.values[3]);
    expect(actions).toEqual([`${entity}.rename`, `${entity}.hide`, `${entity}.reorder`]);
  });

  test("does not log a rename when the sent name is unchanged", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(row);
    if (index) db.first.mockResolvedValueOnce({ present: 1 });
    db.first.mockResolvedValueOnce({ ...row, active: 0 });
    await invoke(patch, db.env, "admin", "PATCH", { id, name: row.name, active: false });
    const statements = db.batch.mock.calls[0]?.[0] as Array<{ sql: string; values: unknown[] }>;
    expect(statements.filter((statement) => statement.sql.includes("INSERT INTO audit_log")).map((statement) => statement.values[3])).toEqual([`${entity}.hide`]);
  });
});

describe("category migration compatibility", () => {
  test("skips the optional unique index when historical duplicates exist", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce(null).mockResolvedValueOnce({ duplicate: 1 });
    await ensureCategoryNameIndex(db.env);
    expect(db.run).not.toHaveBeenCalled();
  });

  test("adds the optional unique index only after a duplicate-free lookup", async () => {
    const db = mockDatabase();
    await ensureCategoryNameIndex(db.env);
    expect(db.prepare).toHaveBeenCalledWith("CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_name_nocase ON categories(name COLLATE NOCASE)");
    expect(db.run).toHaveBeenCalledOnce();
  });

  test("allows lifecycle edits of legacy duplicates when their name is unchanged", async () => {
    const db = mockDatabase();
    const row = resources[0].row;
    db.first.mockResolvedValueOnce(row).mockResolvedValueOnce(null).mockResolvedValueOnce({ duplicate: 1 }).mockResolvedValueOnce({ ...row, active: 0 });
    await invoke(patchCategory, db.env, "admin", "PATCH", { id, name: row.name, active: false });
    expect(db.run).not.toHaveBeenCalled();
    expect(db.batch).toHaveBeenCalledOnce();
  });

  test("rejects explicit shopkeeper creation status/order fields", async () => {
    const db = mockDatabase();
    await expect(invoke(createCategory, db.env, "shopkeeper", "POST", { name: "Lens", active: true })).rejects.toMatchObject({ status: 403 });
    await expect(invoke(createCategory, db.env, "shopkeeper", "POST", { name: "Lens", sort_order: 0 })).rejects.toMatchObject({ status: 403 });
    expect(db.batch).not.toHaveBeenCalled();
  });
});

describe("catalog removal", () => {
  test("permanently deletes an unused category and audits the outcome", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce({ id, name: "Unused", active: 1 }).mockResolvedValueOnce({ sale_item_count: 0, product_count: 0, product_sale_item_count: 0 });
    const res = await invoke(removeCategory, db.env, "admin", "DELETE", undefined);
    expect(res.json).toHaveBeenCalledWith({ ok: true, outcome: "deleted", message: "Category removed." });
    const statements = db.batch.mock.calls[0]?.[0] as Array<{ sql: string }>;
    expect(statements.some((statement) => statement.sql.includes("DELETE FROM categories"))).toBe(true);
    expect(statements.some((statement) => statement.sql.includes("INSERT INTO audit_log"))).toBe(true);
  });

  test("hides a category used on a past bill", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce({ id, name: "Used", active: 1 }).mockResolvedValueOnce({ sale_item_count: 1, product_count: 0, product_sale_item_count: 0 });
    const res = await invoke(removeCategory, db.env, "admin", "DELETE");
    expect(res.json).toHaveBeenCalledWith({ ok: true, outcome: "hidden", message: "Used on past bills, so it was hidden. Bills keep their name." });
    expect((db.batch.mock.calls[0]?.[0] as Array<{ sql: string }>)[0]?.sql).toContain("UPDATE categories SET active = 0");
  });

  test.each([removeCategory, removeLensName])("denies shopkeeper removal", async (handler) => {
    const db = mockDatabase();
    await expect(invoke(handler, db.env, "shopkeeper", "DELETE")).rejects.toMatchObject({ status: 403 });
    expect(db.batch).not.toHaveBeenCalled();
  });

  test("hides a lens name referenced by a bill snapshot", async () => {
    const db = mockDatabase();
    db.first.mockResolvedValueOnce({ id, name: "Clear", active: 1 }).mockResolvedValueOnce({ count: 1 });
    const res = await invoke(removeLensName, db.env, "admin", "DELETE");
    expect(res.json).toHaveBeenCalledWith({ ok: true, outcome: "hidden", message: "Used on past bills, so it was hidden. Bills keep their name." });
    expect((db.batch.mock.calls[0]?.[0] as Array<{ sql: string }>)[0]?.sql).toContain("UPDATE lens_names SET active = 0");
    expect(db.prepare.mock.calls.find(([sql]) => sql.includes("known_names"))?.[0]).toContain("audit_log");
  });
});
