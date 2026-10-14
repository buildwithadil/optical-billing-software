import { describe, expect, test } from "vitest";
import { accentForSurface, bestContrastText, contrastRatio, hasAccessibleAccent, hasThemeAccentContrast, isDangerHue } from "./theme";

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

  test("derives readable accents for both application surfaces", () => {
    const light = accentForSurface("#2563eb", "light");
    const dark = accentForSurface("#2563eb", "dark");
    expect(light).toBeTruthy();
    expect(dark).toBeTruthy();
    expect(contrastRatio(light!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark!, "#0a0a0b")).toBeGreaterThanOrEqual(4.5);
    expect(hasThemeAccentContrast("#2563eb")).toBe(true);
  });

  test("reserves hues close to danger red", () => {
    expect(isDangerHue("#dc2626")).toBe(true);
    expect(isDangerHue("#f59e0b")).toBe(false);
    expect(isDangerHue("#0f766e")).toBe(false);
  });
});
