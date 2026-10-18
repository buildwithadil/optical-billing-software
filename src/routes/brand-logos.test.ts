import { BlazeRequest } from "blazefw";
import { describe, expect, test, vi } from "vitest";
import { brandLogoInputSchema, brandLogoPatchSchema, MAX_BRAND_LOGO_DATA_URL_LENGTH } from "../../shared/schemas";
import { brandLogoPatchUpdate, brandLogoResponse, createBrandLogo, listBrandLogos, patchBrandLogo } from "./brand-logos";
import { setAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

const id = "00000000-0000-4000-8000-000000000001";
const logo = "data:image/png;base64,AAAA";

function database(firstValue: unknown, changes: number) {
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
      all: vi.fn().mockResolvedValue({ results: [] }),
      run: vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    };
    statements.push(statement);
    return statement;
  });
  const batch = vi.fn().mockResolvedValue([{ meta: { changes } }, { meta: { changes } }]);
  const env = { DB: { prepare, batch } } as unknown as Env;
  return { env, prepare, statements, batch };
}

function request(body: unknown, env: Env): BlazeRequest<Env> {
  return new BlazeRequest(new Request("https://example.test/api/brand-logos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }), env, {} as ExecutionContext);
}

async function invoke(
  handler: typeof createBrandLogo | typeof patchBrandLogo,
  db: ReturnType<typeof database>,
  body: unknown
) {
  const req = request(body, db.env);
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
    const all = vi.fn().mockResolvedValue({ results: [row] });
    const prepare = vi.fn(() => ({ all }));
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
    expect(db.statements[0]?.sql).toContain("COUNT(*) FROM brand_logos WHERE active = 1");
  });

  test("rejects reactivating an inactive logo at the seven-logo cap", async () => {
    const db = database({ id, name: "Ray-Ban", data_url: logo, sort_order: 0, active: 0, created_at: "old" }, 0);
    await expect(invoke(patchBrandLogo, db, { id, active: true })).rejects.toMatchObject({
      status: 409,
      meta: { code: "BRAND_LOGO_ACTIVE_CAP" }
    });
    expect(db.statements[1]?.sql).toContain("COUNT(*) FROM brand_logos WHERE active = 1");
  });
});
