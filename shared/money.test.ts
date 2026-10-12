import { describe, expect, test } from "vitest";
import { formatINR, paiseToRupees, roundHalfUpDivision, roundToNearestRupeePaise, rupeesToPaise } from "./money";

describe("money helpers", () => {
  test("formats integer paise without floating point", () => {
    expect(formatINR(0)).toBe("₹0.00");
    expect(formatINR(123456789)).toBe("₹12,34,567.89");
    expect(formatINR(-125)).toBe("−₹1.25");
  });

  test("rounds half up and to the nearest rupee", () => {
    expect(roundHalfUpDivision(5, 2)).toBe(3);
    expect(roundHalfUpDivision(4, 2)).toBe(2);
    expect(roundToNearestRupeePaise(149)).toBe(100);
    expect(roundToNearestRupeePaise(150)).toBe(200);
  });

  test("converts decimal rupees to paise without a floating point calculation", () => {
    expect(rupeesToPaise("1")).toBe(100);
    expect(rupeesToPaise("12.3")).toBe(1230);
    expect(rupeesToPaise("12.34")).toBe(1234);
    expect(paiseToRupees(1234)).toBe("12.34");
    expect(() => rupeesToPaise("12.345")).toThrow();
  });
});
