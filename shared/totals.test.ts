import { describe, expect, test } from "vitest";
import { MAX_LINE_PAISE, MAX_SALE_ITEMS } from "./money";
import { calculateSaleTotals } from "./totals";

const line = (_name: string, price: number, rate: number, qty = 1) => ({
  category_name: "Lens",
  qty,
  unit_price_paise: price,
  gst_rate_bp: rate
});

describe("sale totals", () => {
  test("does not calculate any tax when GST is off", () => {
    const result = calculateSaleTotals({
      lines: [line("Plain", 10000, 1200)],
      discount: { type: "amount", amount_paise: 500 },
      gst_applied: false,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    });
    expect(result.cgst_paise).toBe(0);
    expect(result.sgst_paise).toBe(0);
    expect(result.igst_paise).toBe(0);
    expect(result.lines[0].tax_paise).toBe(0);
    expect(result.total_paise).toBe(9500);
  });

  test("allocates amount discounts proportionally and preserves the exact discount", () => {
    const result = calculateSaleTotals({
      lines: [line("A", 10000, 0), line("B", 30000, 0)],
      discount: { type: "amount", amount_paise: 1000 },
      gst_applied: false,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    });
    expect(result.discount_paise).toBe(1000);
    expect(result.lines.map((item) => item.discount_paise)).toEqual([250, 750]);
    expect(result.total_paise).toBe(39000);
  });

  test("supports percentage discounts and multiple GST rates", () => {
    const result = calculateSaleTotals({
      lines: [line("A", 11200, 1200), line("B", 11800, 1800)],
      discount: { type: "percent", percent_bp: 1000 },
      gst_applied: true,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    });
    expect(result.discount_paise).toBe(2300);
    expect(result.lines[0].gst_rate_bp).toBe(1200);
    expect(result.lines[1].gst_rate_bp).toBe(1800);
    expect(result.cgst_paise + result.sgst_paise).toBe(result.lines.reduce((sum, item) => sum + item.tax_paise, 0));
  });

  test("uses the GST rate typed on each item", () => {
    const result = calculateSaleTotals({
      lines: [line("Typed 12", 11200, 1200), line("Typed 18", 11800, 1800)],
      discount: { type: "amount", amount_paise: 0 },
      gst_applied: true,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    });
    expect(result.lines.map((item) => item.gst_rate_bp)).toEqual([1200, 1800]);
    expect(result.lines.map((item) => item.tax_paise)).toEqual([1200, 1800]);
    expect(result.total_paise).toBe(23000);
  });

  test("rounds each line tax and the sale total", () => {
    const result = calculateSaleTotals({
      lines: [line("Odd", 101, 1200, 3)],
      discount: { type: "amount", amount_paise: 0 },
      gst_applied: true,
      tax_inclusive: false,
      tax_split: "igst"
    });
    expect(result.lines[0].tax_paise).toBe(36);
    expect(result.total_paise).toBe(300);
    expect(result.round_off_paise).toBe(-39);
  });

  test("rounds final totals to a rupee", () => {
    const result = calculateSaleTotals({
      lines: [line("Small", 149, 0)],
      discount: { type: "percent", percent_bp: 0 },
      gst_applied: false,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    });
    expect(result.total_paise).toBe(100);
    expect(result.round_off_paise).toBe(-49);
  });

  test("rejects zero-value item prices", () => {
    expect(() => calculateSaleTotals({
      lines: [line("Free", 0, 1200), line("Paid", 101, 0)],
      discount: { type: "amount", amount_paise: 1 },
      gst_applied: false,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    })).toThrow(/positive/u);
  });

  test("rejects an amount discount above the subtotal instead of capping it", () => {
    expect(() => calculateSaleTotals({
      lines: [line("Paid", 101, 0)],
      discount: { type: "amount", amount_paise: 102 },
      gst_applied: false,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    })).toThrow(/subtotal/u);
  });

  test("allows a discount equal to the subtotal", () => {
    const result = calculateSaleTotals({
      lines: [line("Paid", 101, 0)],
      discount: { type: "amount", amount_paise: 101 },
      gst_applied: false,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    });
    expect(result.discount_paise).toBe(101);
    expect(result.total_paise).toBe(0);
  });

  test("uses the requested IGST split for every taxable rate", () => {
    const result = calculateSaleTotals({
      lines: [line("A", 10000, 500), line("B", 10000, 1800)],
      discount: { type: "percent", percent_bp: 500 },
      gst_applied: true,
      tax_inclusive: false,
      tax_split: "igst"
    });
    expect(result.cgst_paise).toBe(0);
    expect(result.sgst_paise).toBe(0);
    expect(result.igst_paise).toBe(result.lines.reduce((sum, item) => sum + item.tax_paise, 0));
  });

  test("supports the bounded maximum line and sale without unsafe money arithmetic", () => {
    const result = calculateSaleTotals({
      lines: Array.from({ length: MAX_SALE_ITEMS }, (_, index) => line(`Max ${index}`, 10_000_000_000, 5000, 99)),
      discount: { type: "amount", amount_paise: 0 },
      gst_applied: true,
      tax_inclusive: false,
      tax_split: "igst"
    });
    expect(result.lines[0].line_total_paise).toBe(MAX_LINE_PAISE);
    expect(result.total_paise).toBe(148_500_000_000_000);
  });

  test("rejects GST rates above the typed bound", () => {
    expect(() => calculateSaleTotals({
      lines: [line("Invalid", 10000, 5001)],
      discount: { type: "amount", amount_paise: 0 },
      gst_applied: true,
      tax_inclusive: true,
      tax_split: "cgst_sgst"
    })).toThrow();
  });
});
