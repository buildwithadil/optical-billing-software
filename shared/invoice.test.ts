import { describe, expect, test } from "vitest";
import { financialYear, formatInvoiceNumber } from "./invoice";

describe("financial years and invoice numbers", () => {
  test("uses 1 April in Asia/Kolkata as the financial year boundary", () => {
    expect(financialYear("2026-03-31T17:59:59.000Z")).toBe("25-26");
    expect(financialYear("2026-03-31T18:30:00.000Z")).toBe("26-27");
    expect(financialYear("2026-04-01")).toBe("26-27");
  });

  test("replaces invoice format tokens and pads the sequence", () => {
    expect(formatInvoiceNumber("{PREFIX}/{FY}/{SEQ4}", "SHOP1", "26-27", 1)).toBe("SHOP1/26-27/0001");
    expect(formatInvoiceNumber("INV-{SEQ4}", "X", "26-27", 12345)).toBe("INV-12345");
  });
});
