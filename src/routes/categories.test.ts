import { describe, expect, test } from "vitest";
import { categoryPatchUpdate } from "./categories";
import { categoryPatchSchema } from "../../shared/schemas";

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
});
