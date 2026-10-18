import { BlazeRequest, type Handler } from "blazefw";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { customerCreateSchema, customerListQuerySchema, saleCreateSchema, saleListQuerySchema } from "./schemas";
import { MAX_JSON_BODY_BYTES, parseJson, parseQuery } from "../src/lib/http";
import { passwordPolicyError } from "../src/lib/password-policy";
import { setAuthenticatedUser, type Role } from "../src/lib/session";
import { hashPassword, verifyPassword } from "../src/lib/crypto";
import { changePassword } from "../src/routes/auth";
import { patchUser, resetPassword } from "../src/routes/users";
import { patchCustomer } from "../src/routes/customers";
import { patchShop } from "../src/routes/shops";
import type { Env } from "../src/types";

vi.mock("../src/lib/crypto", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/crypto")>(),
  hashPassword: vi.fn(async () => "new-password-hash"),
  verifyPassword: vi.fn(async () => true)
}));

const id = "00000000-0000-4000-8000-000000000001";
const actorId = "00000000-0000-4000-8000-000000000002";

function database() {
  const first = vi.fn<(sql: string, values: unknown[]) => Promise<unknown>>().mockResolvedValue(null);
  const all = vi.fn().mockResolvedValue({ results: [] });
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } });
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const prepare = vi.fn((sql: string) => {
    const statement = {
      sql,
      values: [] as unknown[],
      bind(...values: unknown[]) { statement.values = values; return statement; },
      first() { return first(sql, statement.values); },
      all,
      run
    };
    statements.push(statement);
    return statement;
  });
  const batch = vi.fn().mockResolvedValue([]);
  const env = { DB: { prepare, batch } as unknown as D1Database } as Env;
  return { env, first, all, run, batch, statements };
}

function request(body: unknown, env = {} as Env, query = ""): BlazeRequest<Env> {
  return new BlazeRequest(new Request(`https://example.test/api/test${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }), env, {} as ExecutionContext);
}

async function invoke(handler: Handler<Env>, db: ReturnType<typeof database>, role: Role, body: unknown) {
  const req = request(body, db.env);
  req.params.id = id;
  setAuthenticatedUser(req, { id: actorId, username: "actor", name: "Actor", role });
  const res = { json: vi.fn(), cookie: vi.fn(), status: vi.fn().mockReturnThis() };
  await handler(req, res as never, (() => undefined) as never);
  return res;
}

beforeEach(() => vi.clearAllMocks());

describe("Worker validation error contract", () => {
  test("returns transformed, valid JSON and query values", async () => {
    expect(await parseJson(request({ name: "Asha Rao", phone: "+91 98765-43210" }), customerCreateSchema))
      .toEqual({ name: "Asha Rao", phone: "9876543210" });
    expect(parseQuery(request({}, {} as Env, "?limit=25&q=Asha"), customerListQuerySchema)).toEqual({ limit: 25, q: "Asha" });
  });

  test("returns 422 VALIDATION with named JSON fields", async () => {
    await expect(parseJson(request({ name: "1", phone: "bad" }), customerCreateSchema)).rejects.toMatchObject({
      status: 422, meta: { code: "VALIDATION", fields: { name: expect.any(String), phone: expect.any(String) } }
    });
  });

  test("keeps nested item and discount issue paths useful to forms", async () => {
    const sale = { id, shop_id: id, customer_id: id, items: [{ category_name: "Frame", qty: 1, unit_price_paise: 100 }], discount: { type: "amount", amount_paise: 101 } };
    await expect(parseJson(request(sale), saleCreateSchema)).rejects.toMatchObject({
      status: 422, meta: { code: "VALIDATION", fields: { "discount.amount_paise": expect.any(String) } }
    });
    await expect(parseJson(request({ ...sale, discount: { type: "amount", amount_paise: 0 }, items: [{ category_name: "Frame", qty: 100, unit_price_paise: 0 }] }), saleCreateSchema)).rejects.toMatchObject({
      status: 422, meta: { code: "VALIDATION", fields: { "items.0.qty": expect.any(String), "items.0.unit_price_paise": expect.any(String) } }
    });
  });

  test("returns 422 VALIDATION with named query fields and date-order errors", () => {
    for (const query of ["?q=" + "x".repeat(61), "?from=2026-02-30", "?from=2026-10-20&to=2026-10-19"]) {
      expect(() => parseQuery(request({}, {} as Env, query), saleListQuerySchema)).toThrow(expect.objectContaining({
        status: 422, meta: { code: "VALIDATION", fields: expect.any(Object) }
      }));
    }
    try {
      parseQuery(request({}, {} as Env, "?from=2026-10-20&to=2026-10-19"), saleListQuerySchema);
      expect.unreachable("Reversed dates must fail");
    } catch (error) {
      expect(error).toMatchObject({ status: 422, meta: { code: "VALIDATION", fields: { to: expect.any(String) } } });
    }
  });

  test("reports malformed JSON as 422 while retaining the oversized-body 413 limit", async () => {
    const malformed = new BlazeRequest(new Request("https://example.test/api/test", { method: "POST", body: "{" }), {} as Env, {} as ExecutionContext);
    await expect(parseJson(malformed, customerCreateSchema)).rejects.toMatchObject({
      status: 422, meta: { code: "VALIDATION", fields: { body: expect.any(String) } }
    });
    await expect(parseJson(request({ name: "x".repeat(MAX_JSON_BODY_BYTES) }), customerCreateSchema)).rejects.toMatchObject({
      status: 413, meta: { code: "PAYLOAD_TOO_LARGE" }
    });
  });
});

describe("role-aware password routes", () => {
  test("change-password uses the authenticated actor's role", async () => {
    const admin = database();
    await expect(invoke(changePassword, admin, "admin", { current_password: "x", new_password: "123456", confirm_password: "123456" })).rejects.toMatchObject({
      status: 422, meta: { code: "VALIDATION", fields: { new_password: expect.any(String) } }
    });
    expect(admin.first).not.toHaveBeenCalled();
    const keeper = database();
    keeper.first.mockResolvedValue({ password_hash: "old-hash" });
    await invoke(changePassword, keeper, "shopkeeper", { current_password: "x", new_password: "123456", confirm_password: "123456" });
    expect(verifyPassword).toHaveBeenCalledWith("x", "old-hash");
    expect(hashPassword).toHaveBeenCalledWith("123456");
    expect(keeper.batch).toHaveBeenCalledOnce();
  });

  test("admin resetting a shopkeeper uses the target's six-character policy", async () => {
    const db = database();
    db.first.mockResolvedValue({ id, username: "keeper", name: "Keeper", role: "shopkeeper", active: 1 });
    await invoke(resetPassword, db, "admin", { password: "123456", confirm_password: "123456" });
    expect(hashPassword).toHaveBeenCalledWith("123456");
    expect(db.batch).toHaveBeenCalledOnce();
    expect(db.statements.some((statement) => statement.sql === "DELETE FROM sessions WHERE user_id = ?" && statement.values[0] === id)).toBe(true);
  });

  test("resetting an admin uses the target's ten-character policy", async () => {
    const db = database();
    db.first.mockResolvedValue({ id, username: "admin", name: "Admin", role: "admin", active: 1 });
    await expect(invoke(resetPassword, db, "admin", { password: "123456", confirm_password: "123456" })).rejects.toMatchObject({
      status: 422, meta: { code: "VALIDATION", fields: { password: expect.any(String) } }
    });
    expect(db.batch).not.toHaveBeenCalled();
    await invoke(resetPassword, db, "admin", { password: "1234567890", confirm_password: "1234567890" });
    expect(hashPassword).toHaveBeenCalledWith("1234567890");
  });

  test("both routes reject missing/mismatched confirmation before any password writes", async () => {
    for (const confirmation of [undefined, "different"]) {
      const db = database();
      db.first.mockResolvedValue({ id, username: "admin", name: "Admin", role: "admin", active: 1 });
      await expect(invoke(resetPassword, db, "admin", { password: "1234567890", confirm_password: confirmation })).rejects.toMatchObject({
        status: 422, meta: { code: "VALIDATION", fields: { confirm_password: expect.any(String) } }
      });
      await expect(invoke(changePassword, db, "admin", { current_password: "old", new_password: "1234567890", confirm_password: confirmation })).rejects.toMatchObject({
        status: 422, meta: { code: "VALIDATION", fields: { confirm_password: expect.any(String) } }
      });
      expect(db.batch).not.toHaveBeenCalled();
    }
  });

  test("the compatibility password helper delegates to shared policy, including the maximum", () => {
    expect(passwordPolicyError("admin", "1234567890")).toBeNull();
    expect(passwordPolicyError("admin", "123456789")).toContain("10");
    expect(passwordPolicyError("shopkeeper", "123456")).toBeNull();
    expect(passwordPolicyError("shopkeeper", "12345")).toContain("6");
    expect(passwordPolicyError("admin", "x".repeat(257))).not.toBeNull();
  });
});

describe("legacy-safe patch routes", () => {
  test("updates only the customer field sent and returns old invalid fields unchanged", async () => {
    const db = database();
    const legacy = { id, name: "Customer 1", phone: "old phone", alt_phone: "bad", email: "bad", address: "x".repeat(500), state_code: "MH", dob: "2099-02-30", notes: "old", created_at: "old", updated_at: "old" };
    db.first.mockResolvedValue(legacy);
    const res = await invoke(patchCustomer, db, "admin", { notes: "Updated" });
    const update = db.statements.find((statement) => statement.sql.includes("UPDATE customers SET"));
    expect(update?.sql).toMatch(/SET notes = \?, updated_at = \?/u);
    expect(update?.values).toEqual(["Updated", expect.any(String), id]);
    expect(update?.sql).not.toContain("phone =");
    expect(res.json).toHaveBeenCalledWith(legacy);
  });

  test("updates only the shop field sent without revalidating old tax/contact/branding data", async () => {
    const db = database();
    const legacy = { id, name: "Shop 1", invoice_prefix: "old-prefix", invoice_format: "old", gstin: "invalid", phone: "bad", email: "invalid", invoice_accent: "invalid", logo_data_url: "invalid", active: 1, tax_inclusive: 1 };
    db.first.mockResolvedValue(legacy);
  const res = await invoke(patchShop, db, "admin", { id, invoice_footer: "Saved footer" });
    const update = db.statements.find((statement) => statement.sql.startsWith("UPDATE shops SET"));
    expect(update?.sql).toBe("UPDATE shops SET invoice_footer = ?, updated_at = ? WHERE id = ?");
  expect(update?.values).toEqual(["Saved footer", expect.any(String), id]);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ name: "Shop 1", gstin: "invalid", email: "invalid" }));
  });

  test("updates only the user field sent without revalidating a legacy name or assignment", async () => {
    const db = database();
    const legacy = { id, username: "Legacy USER", name: "Keeper 1", role: "shopkeeper", active: 1, created_at: "old", last_login_at: null };
    db.first.mockResolvedValue(legacy);
    await invoke(patchUser, db, "admin", { id, active: false });
    const update = db.statements.find((statement) => statement.sql.startsWith("UPDATE users SET"));
    expect(update?.sql).toBe("UPDATE users SET active = ? WHERE id = ?");
    expect(update?.values).toEqual([0, id]);
  });
});
