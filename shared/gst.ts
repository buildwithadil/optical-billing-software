import { roundHalfUpDivision, assertNonNegativePaise, type Paise } from "./money";

export type TaxSplit = "cgst_sgst" | "igst";

export interface GstLineInput {
  gross_paise: Paise;
  discount_paise: Paise;
  gst_rate_bp: number;
}

export interface GstLineResult {
  taxable_paise: Paise;
  tax_paise: Paise;
  cgst_paise: Paise;
  sgst_paise: Paise;
  igst_paise: Paise;
  line_total_paise: Paise;
}

export function calculateGstLine(input: GstLineInput, taxInclusive: boolean, split: TaxSplit): GstLineResult {
  assertNonNegativePaise(input.gross_paise, "Gross line amount");
  assertNonNegativePaise(input.discount_paise, "Line discount");
  if (input.discount_paise > input.gross_paise) throw new Error("Line discount cannot exceed the gross line amount");
  const grossAfterDiscount = assertNonNegativePaise(input.gross_paise - input.discount_paise, "Discounted line amount");
  if (!Number.isSafeInteger(input.gst_rate_bp) || input.gst_rate_bp < 0 || input.gst_rate_bp > 10000) {
    throw new Error("GST rate must be between 0 and 10000 basis points");
  }

  if (input.gst_rate_bp === 0) {
    return {
      taxable_paise: grossAfterDiscount,
      tax_paise: 0,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 0,
      line_total_paise: grossAfterDiscount
    };
  }

  const taxable = taxInclusive
    ? roundHalfUpDivision(grossAfterDiscount * 10000, 10000 + input.gst_rate_bp)
    : grossAfterDiscount;
  const tax = taxInclusive
    ? grossAfterDiscount - taxable
    : roundHalfUpDivision(taxable * input.gst_rate_bp, 10000);

  if (split === "igst") {
    return {
      taxable_paise: taxable,
      tax_paise: tax,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: tax,
      line_total_paise: taxInclusive ? grossAfterDiscount : taxable + tax
    };
  }

  const cgst = Math.floor(tax / 2);
  const sgst = tax - cgst;
  return {
    taxable_paise: taxable,
    tax_paise: tax,
    cgst_paise: cgst,
    sgst_paise: sgst,
    igst_paise: 0,
    line_total_paise: taxInclusive ? grossAfterDiscount : taxable + tax
  };
}
