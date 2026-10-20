import { BlazeRequest } from "blazefw";
import { describe, expect, test, vi } from "vitest";
import { brandLogoInputSchema, brandLogoPatchSchema, MAX_BRAND_LOGO_DATA_URL_LENGTH } from "../../shared/schemas";
import { brandLogoPatchUpdate, brandLogoResponse, createBrandLogo, listBrandLogos, patchBrandLogo, removeBrandLogo } from "./brand-logos";
import { setAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

const id = "00000000-0000-4000-8000-000000000001";
const logo = "data:image/png;base64,AAAA";

function database(firstValue: unknown, changes: number, legacy = false) {
  const first = vi.fn().mockResolvedValue(firstValue);
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const prepare = vi.fn((sql: string) => {
    const statement = {
      sql,
      values: [] as unknown[],
      bind(...values: unknown[]) {
        statement.values = values;
        return statement;
      },
      first() {
        return first();
      },
      all: vi.fn().mockResolvedValue({ results: sql === "PRAGMA table_info(brand_logos)"
        ? legacy
          ? [{ name: "id" }, { name: "name" }, { name: "logo_data_url" }, { name: "hidden" }, { name: "created_by" }, { name: "created_at" }]
          : [{ name: "id" }, { name: "name" }, { name: "data_url" }, { name: "sort_order" }, { name: "active" }, { name: "created_at" }]
        : [] }),
      run: vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    };
    statements.push(statement);
    return statement;
  });
  const batch = vi.fn().mockResolvedValue([{ meta: { changes } }, { meta: { changes } }]);
  const env = { DB: { prepare, batch } } as unknown as Env;
  return { env, first, prepare, statements, batch };
}

function request(body: unknown, env: Env, method: "POST" | "DELETE" = "POST"): BlazeRequest<Env> {
  return new BlazeRequest(new Request("https://example.test/api/brand-logos", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env, {} as ExecutionContext);
}

async function invoke(
  handler: typeof createBrandLogo | typeof patchBrandLogo | typeof removeBrandLogo,
  db: ReturnType<typeof database>,
  body?: unknown,
  method: "POST" | "DELETE" = "POST"
) {
  const req = request(body, db.env, method);
  setAuthenticatedUser(req, { id, username: "admin", name: "Admin", role: "admin" });
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis() };
  await handler(req, res as never, (() => undefined) as never);
  return res;
}

describe("brand logo API payloads", () => {
  test("validates the exact append-only asset fields and mutable metadata", () => {
    expect(brandLogoInputSchema.parse({ name: "  Ray-Ban  ", data_url: logo })).toEqual({ name: "Ray-Ban", data_url: logo, sort_order: 0, active: true });
    expect(brandLogoInputSchema.safeParse({ name: "A", data_url: logo }).success).toBe(false);
    expect(brandLogoInputSchema.safeParse({ name: "Ray-Ban", data_url: "https://example.test/logo.png" }).success).toBe(false);
    expect(brandLogoInputSchema.safeParse({ name: "Ray-Ban", data_url: `${"data:image/png;base64,"}${"A".repeat(MAX_BRAND_LOGO_DATA_URL_LENGTH)}` }).success).toBe(false);
    expect(brandLogoPatchUpdate(brandLogoPatchSchema.parse({ id, name: "New name", active: false, sort_order: 3 }))).toEqual({
      fields: ["name", "active", "sort_order"],
      values: ["New name", 0, 3]
    });
    expect(brandLogoPatchSchema.safeParse({ id, data_url: logo }).success).toBe(false);
    expect(brandLogoPatchSchema.safeParse({ id }).success).toBe(false);
  });

  test("serializes inactive records without changing their stored asset", () => {
    expect(brandLogoResponse({ id, name: "Ray-Ban", data_url: logo, sort_order: 2, active: 0, created_at: "old" })).toEqual({
      id,
      name: "Ray-Ban",
      data_url: logo,
      sort_order: 2,
      active: false,
      created_at: "old"
    });
  });

  test.each(["admin", "shopkeeper"] as const)("lists inactive records for authenticated %s users", async (role) => {
    const row = { id, name: "Ray-Ban", data_url: logo, sort_order: 2, active: 0, created_at: "old" };
    const all = vi.fn().mockImplementation((sql: string) => ({
      results: sql === "PRAGMA table_info(brand_logos)"
        ? [{ name: "id" }, { name: "name" }, { name: "data_url" }, { name: "sort_order" }, { name: "active" }, { name: "created_at" }]
        : [row]
    }));
    const prepare = vi.fn((sql: string) => ({ all: () => all(sql) }));
    const req = { env: { DB: { prepare } } as unknown as Env };
    setAuthenticatedUser(req as never, { id, username: role, name: "Actor", role });
    const res = { json: vi.fn() };

    await listBrandLogos(req as never, res as never, (() => undefined) as never);

    expect(prepare).toHaveBeenCalledWith(expect.stringContaining("FROM brand_logos"));
    expect(res.json).toHaveBeenCalledWith({ brand_logos: [expect.objectContaining({ id, active: false, data_url: logo, sort_order: 2 })] });
  });

  test("rejects an active create at the seven-logo cap", async () => {
    const db = database(null, 0);
    await expect(invoke(createBrandLogo, db, { name: "Ray-Ban", data_url: logo })).rejects.toMatchObject({
      status: 409,
      meta: { code: "BRAND_LOGO_ACTIVE_CAP" }
    });
    expect(db.statements.some((statement) => statement.sql.includes("COUNT(*) FROM brand_logos WHERE active = 1"))).toBe(true);
  });

  test("rejects reactivating an inactive logo at the seven-logo cap", async () => {
    const db = database({ id, name: "Ray-Ban", data_url: logo, sort_order: 0, active: 0, created_at: "old" }, 0);
    await expect(invoke(patchBrandLogo, db, { id, active: true })).rejects.toMatchObject({
      status: 409,
      meta: { code: "BRAND_LOGO_ACTIVE_CAP" }
    });
    expect(db.statements.some((statement) => statement.sql.includes("COUNT(*) FROM brand_logos WHERE active = 1"))).toBe(true);
  });

  test("deletes an unused logo and audits it", async () => {
    const db = database({ id, name: "Ray-Ban", active: 1 }, 1);
    db.first.mockResolvedValueOnce({ id, name: "Ray-Ban", active: 1 }).mockResolvedValueOnce({ count: 0 });
    const res = await invoke(removeBrandLogo, db, undefined, "DELETE");
    expect(res.json).toHaveBeenCalledWith({ ok: true, outcome: "deleted", message: "Brand logo removed." });
    expect(db.statements.some((statement) => statement.sql.includes("DELETE FROM brand_logos"))).toBe(true);
  });

  test("hides a logo referenced by a past bill", async () => {
    const db = database({ id, name: "Ray-Ban", active: 1 }, 1);
    db.first.mockResolvedValueOnce({ id, name: "Ray-Ban", active: 1 }).mockResolvedValueOnce({ count: 2 });
    const res = await invoke(removeBrandLogo, db, undefined, "DELETE");
    expect(res.json).toHaveBeenCalledWith({ ok: true, outcome: "hidden", message: "Used on past bills, so it was hidden. Existing bills keep this logo." });
    expect(db.statements.some((statement) => statement.sql.includes("UPDATE brand_logos SET active = 0"))).toBe(true);
  });

  test("does not let a shopkeeper remove a logo", async () => {
    const db = database(null, 1);
    const req = request(undefined, db.env, "DELETE");
    setAuthenticatedUser(req, { id, username: "shopkeeper", name: "Shopkeeper", role: "shopkeeper" });
    await expect(removeBrandLogo(req, { json: vi.fn() } as never, (() => undefined) as never)).rejects.toMatchObject({ status: 403 });
  });

  test("supports the legacy local layout without losing creator or image data", async () => {
    const db = database({ id, name: "Legacy Logo", data_url: logo, sort_order: 0, active: 1, created_at: "old" }, 1, true);
    const res = await invoke(createBrandLogo, db, { name: "Legacy Logo", data_url: logo }, "POST");
    expect(res.status).toHaveBeenCalledWith(201);
    expect(db.statements.some((statement) => statement.sql.includes("logo_data_url") && statement.sql.includes("created_by"))).toBe(true);
    expect(db.statements.some((statement) => statement.sql.includes("hidden = 0"))).toBe(true);
  });

  test("maps legacy hidden state and hides referenced legacy rows", async () => {
    const db = database({ id, name: "Legacy Logo", data_url: logo, sort_order: 0, active: 1, created_at: "old" }, 1, true);
    db.first.mockResolvedValueOnce({ id, name: "Legacy Logo", active: 1 }).mockResolvedValueOnce({ count: 1 });
    const res = await invoke(removeBrandLogo, db, undefined, "DELETE");
    expect(res.json).toHaveBeenCalledWith({ ok: true, outcome: "hidden", message: "Used on past bills, so it was hidden. Existing bills keep this logo." });
    expect(db.statements.some((statement) => statement.sql.includes("UPDATE brand_logos SET hidden = 1"))).toBe(true);
  });

  test("rejects legacy ordering changes instead of reporting a false success", async () => {
    const db = database({ id, name: "Legacy Logo", data_url: logo, sort_order: 0, active: 1, created_at: "old" }, 1, true);
    await expect(invoke(patchBrandLogo, db, { id, sort_order: 1 })).rejects.toMatchObject({
      status: 409,
      meta: { code: "BRAND_LOGO_ORDER_UNSUPPORTED" }
    });
    expect(db.statements.some((statement) => statement.sql.includes("UPDATE brand_logos"))).toBe(false);
  });
});
