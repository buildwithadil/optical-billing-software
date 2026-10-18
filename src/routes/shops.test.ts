import { describe, expect, test } from "vitest";
import { requireRole } from "../middleware/auth";
import { shopDeletionConflict, shopPatchUpdate } from "./shops";
import { shopPatchSchema } from "../../shared/schemas";

describe("shop PATCH updates", () => {
  test("converts and writes only sent values, including null, false, and zero-like fields", () => {
    const patch = shopPatchSchema.parse({
      id: "00000000-0000-4000-8000-000000000001",
      email: null,
      tax_inclusive: false,
      paper_format: "THERMAL80",
      active: false
    });
    expect(shopPatchUpdate(patch)).toEqual({
      fields: ["email", "tax_inclusive", "paper_format", "active"],
      values: [null, 0, "THERMAL80", 0]
    });
  });
});

describe("shop deletion guards", () => {
  test("allows a zero-sales shop when another active shop remains", () => {
    expect(shopDeletionConflict({ sales: 0, active: true, activeShopCount: 2 })).toBeNull();
  });

  test("rejects deletion when the shop has sales", () => {
    expect(shopDeletionConflict({ sales: 1, active: false, activeShopCount: 1 })).toBe("SHOP_HAS_SALES");
  });

  test("rejects deleting the last active shop", () => {
    expect(shopDeletionConflict({ sales: 0, active: true, activeShopCount: 1 })).toBe("LAST_ACTIVE_SHOP");
  });

  test("shopkeepers receive a 403 for the admin role guard", () => {
    const handler = requireRole("admin");
    const request = { user: { id: "user", username: "keeper", name: "Keeper", role: "shopkeeper" } };
    expect(() => handler(request as never, {} as never, (() => undefined) as never)).toThrow(/Forbidden/u);
  });
});
