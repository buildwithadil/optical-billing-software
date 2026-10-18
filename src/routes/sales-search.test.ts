import { describe, expect, test } from "vitest";
import { salesSearchMatches, salesSearchMode } from "./sales-search";

const sale = { invoice_no: "SHOP/26-27/0016", customer_name: "Asha Rao", customer_phone: "9876543210" };

describe("sales search", () => {
  test("matches customer name for text input", () => {
    expect(salesSearchMode("asha")).toBe("text");
    expect(salesSearchMatches(sale, "asha")).toBe(true);
  });
  test("matches customer phone for digits-only input", () => {
    expect(salesSearchMode("7654")).toBe("digits");
    expect(salesSearchMatches(sale, "7654")).toBe(true);
  });
  test("matches invoice number for text and digits-only input", () => {
    expect(salesSearchMatches(sale, "16")).toBe(true);
    expect(salesSearchMatches(sale, "0016")).toBe(true);
    expect(salesSearchMatches(sale, "26-27")).toBe(true);
  });
  test("ignores queries shorter than two characters", () => {
    expect(salesSearchMode("1")).toBe("none");
    expect(salesSearchMatches(sale, "1")).toBe(true);
  });
});
