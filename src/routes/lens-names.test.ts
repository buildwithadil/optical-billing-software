import { describe, expect, test } from "vitest";
import { lensNameConflict, lensNamePatchAllowed, lensNamePatchUpdate } from "./lens-names";
import { lensNameInputSchema, lensNamePatchSchema } from "../../shared/schemas";

describe("lens name permissions and validation", () => {
  test("allows shopkeepers to rename but not hide or reorder", () => {
    expect(lensNamePatchAllowed("shopkeeper", ["name"])).toBe(true);
    expect(lensNamePatchAllowed("shopkeeper", ["active"])).toBe(false);
    expect(lensNamePatchAllowed("shopkeeper", ["sort_order"])).toBe(false);
    expect(lensNamePatchAllowed("admin", ["name", "active", "sort_order"])).toBe(true);
  });

  test("trims names and enforces the two-to-forty character bound", () => {
    expect(lensNameInputSchema.parse({ name: "  Clear  " }).name).toBe("Clear");
    expect(lensNameConflict(" Clear ", "clear")).toBe(true);
    expect(lensNameInputSchema.safeParse({ name: "x" }).success).toBe(false);
    expect(lensNameInputSchema.safeParse({ name: "x".repeat(41) }).success).toBe(false);
  });

  test("preserves false and zero in admin patches", () => {
    const patch = lensNamePatchSchema.parse({
      id: "00000000-0000-4000-8000-000000000001",
      sort_order: 0,
      active: false
    });
    expect(lensNamePatchUpdate(patch)).toEqual({ fields: ["sort_order", "active"], values: [0, 0] });
  });
});
