import { describe, expect, test } from "vitest";
import { categoryNameConflict, categoryPatchAllowed, categoryPatchUpdate } from "./categories";
import { categoryInputSchema, categoryPatchSchema } from "../../shared/schemas";

describe("category PATCH updates", () => {
  test("keeps a partial reorder partial and preserves false/zero values", () => {
    const patch = categoryPatchSchema.parse({
      id: "00000000-0000-4000-8000-000000000001",
      sort_order: 0,
      active: false
    });
    expect(categoryPatchUpdate(patch)).toEqual({
      fields: ["sort_order", "active"],
      values: [0, 0]
    });
  });

  test("allows shopkeeper renames but reserves visibility and ordering for admins", () => {
    expect(categoryPatchAllowed("shopkeeper", ["name"])).toBe(true);
    expect(categoryPatchAllowed("shopkeeper", ["active"])).toBe(false);
    expect(categoryPatchAllowed("shopkeeper", ["sort_order"])).toBe(false);
    expect(categoryPatchAllowed("shopkeeper", ["name", "active"])).toBe(false);
    expect(categoryPatchAllowed("shopkeeper", ["kind"])).toBe(false);
    expect(categoryPatchAllowed("admin", ["name", "sort_order", "active"])).toBe(true);
  });

  test("trims and validates category names", () => {
    expect(categoryInputSchema.parse({ name: "  Lens  " }).name).toBe("Lens");
    expect(categoryInputSchema.safeParse({ name: "" }).success).toBe(false);
    expect(categoryInputSchema.safeParse({ name: " x " }).success).toBe(false);
    expect(categoryInputSchema.safeParse({ name: "x".repeat(41) }).success).toBe(false);
    expect(categoryPatchSchema.safeParse({ id: "00000000-0000-4000-8000-000000000001", name: "x" }).success).toBe(false);
    expect(categoryNameConflict(" Lens ", "lens")).toBe(true);
    expect(categoryNameConflict("Frame", "frame case")).toBe(false);
  });
});
