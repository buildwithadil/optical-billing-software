import { describe, expect, test } from "vitest";
import { calculateGstLine } from "./gst";

describe("GST line calculations", () => {
  test("back-calculates inclusive GST and splits CGST/SGST", () => {
    const result = calculateGstLine({ gross_paise: 11200, discount_paise: 0, gst_rate_bp: 1200 }, true, "cgst_sgst");
    expect(result.taxable_paise).toBe(10000);
    expect(result.tax_paise).toBe(1200);
    expect(result.cgst_paise + result.sgst_paise).toBe(1200);
    expect(result.line_total_paise).toBe(11200);
  });

  test("adds exclusive GST and uses IGST when requested", () => {
    const result = calculateGstLine({ gross_paise: 10000, discount_paise: 1000, gst_rate_bp: 1800 }, false, "igst");
    expect(result.taxable_paise).toBe(9000);
    expect(result.igst_paise).toBe(1620);
    expect(result.line_total_paise).toBe(10620);
  });

  test("handles zero-rate lines without tax", () => {
    expect(calculateGstLine({ gross_paise: 999, discount_paise: 99, gst_rate_bp: 0 }, true, "cgst_sgst")).toMatchObject({
      taxable_paise: 900,
      tax_paise: 0,
      line_total_paise: 900
    });
  });

  test("rejects a line discount larger than its gross amount", () => {
    expect(() => calculateGstLine({ gross_paise: 100, discount_paise: 101, gst_rate_bp: 1200 }, true, "cgst_sgst")).toThrow();
  });

  test("keeps the split tax equal to the rounded line tax", () => {
    const result = calculateGstLine({ gross_paise: 101, discount_paise: 0, gst_rate_bp: 1000 }, false, "cgst_sgst");
    expect(result.tax_paise).toBe(10);
    expect(result.cgst_paise + result.sgst_paise).toBe(result.tax_paise);
    expect(result.igst_paise).toBe(0);
  });
});
