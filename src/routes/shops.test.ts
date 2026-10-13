import { describe, expect, test } from "vitest";
import { shopPatchUpdate } from "./shops";
import { shopPatchSchema } from "../../shared/schemas";

describe("shop PATCH updates", () => {
  test("converts and writes only sent values, including null, false, and zero-like fields", () => {
    const patch = shopPatchSchema.parse({
      id: "00000000-0000-4000-8000-000000000001",
      email: null,
      tax_inclusive: false,
      active: false
    });
    expect(shopPatchUpdate(patch)).toEqual({
      fields: ["email", "tax_inclusive", "active"],
      values: [null, 0, 0]
    });
  });
});
