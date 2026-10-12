import { describe, expect, test } from "vitest";
import { bestContrastText, contrastRatio, hasAccessibleAccent } from "./theme";

describe("theme contrast", () => {
  test("chooses a readable foreground for accessible accents", () => {
    expect(bestContrastText("#2563eb")).toBe("#ffffff");
    expect(bestContrastText("#fef3c7")).toBe("#000000");
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });

  test("rejects malformed accents before they reach the theme", () => {
    expect(hasAccessibleAccent("#77777g")).toBe(false);
    expect(bestContrastText("#77777g")).toBeNull();
  });
});
