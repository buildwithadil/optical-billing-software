import { addPaise, assertNonNegativePaise, MAX_GST_RATE_BP, MAX_MONEY_PAISE, MAX_QUANTITY, MAX_SALE_ITEMS, MAX_UNIT_PRICE_PAISE, multiplyPaise, roundHalfUpDivision, roundToNearestRupeePaise, type Paise } from "./money";
import { calculateGstLine, type TaxSplit } from "./gst";

export interface SaleLineInput {
  id?: string;
  category_id?: string | null;
  product_id?: string | null;
  category_name: string;
  details_json?: string | null;
  qty: number;
  unit_price_paise: Paise;
  gst_rate_bp: number;
}

export type SaleDiscount =
  | { type: "amount"; amount_paise: Paise }
  | { type: "percent"; percent_bp: number };

export interface TotalsOptions {
  lines: SaleLineInput[];
  discount: SaleDiscount;
  gst_applied: boolean;
  tax_inclusive: boolean;
  tax_split: TaxSplit;
}

export interface TotalsLineResult extends SaleLineInput {
  gross_paise: Paise;
  discount_paise: Paise;
  taxable_paise: Paise;
  tax_paise: Paise;
  cgst_paise: Paise;
  sgst_paise: Paise;
  igst_paise: Paise;
  line_total_paise: Paise;
}

export interface SaleTotals {
  subtotal_paise: Paise;
  discount_paise: Paise;
  taxable_paise: Paise;
  cgst_paise: Paise;
  sgst_paise: Paise;
  igst_paise: Paise;
  round_off_paise: Paise;
  total_paise: Paise;
  lines: TotalsLineResult[];
}

interface Allocation {
  index: number;
  amount: number;
  remainder: number;
}

function allocateProportionally(grosses: number[], amount: number): number[] {
  assertNonNegativePaise(amount, "Discount");
  if (amount === 0) return grosses.map(() => 0);
  const subtotal = addPaise(...grosses);
  if (subtotal === 0) return grosses.map(() => 0);

  const allocations: Allocation[] = grosses.map((gross, index) => {
    if (gross === 0) return { index, amount: 0, remainder: -1 };
    const numerator = BigInt(gross) * BigInt(amount);
    const subtotalBig = BigInt(subtotal);
    return {
      index,
      amount: Number(numerator / subtotalBig),
      remainder: Number(numerator % subtotalBig)
    };
  });
  let remaining = amount - allocations.reduce((sum, item) => sum + item.amount, 0);
  allocations.sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (let index = 0; index < allocations.length && remaining > 0; index += 1, remaining -= 1) {
    allocations[index].amount += 1;
  }
  allocations.sort((left, right) => left.index - right.index);
  return allocations.map((item) => item.amount);
}

function discountAmount(discount: SaleDiscount, subtotal: number): number {
  if (discount.type === "amount") {
    assertNonNegativePaise(discount.amount_paise, "Discount");
    if (discount.amount_paise > MAX_MONEY_PAISE) throw new Error("Discount is too large");
    if (discount.amount_paise > subtotal) throw new Error("Discount cannot exceed the subtotal");
    return discount.amount_paise;
  }
  if (!Number.isSafeInteger(discount.percent_bp) || discount.percent_bp < 0 || discount.percent_bp > 10000) {
    throw new Error("Discount percentage must be between 0 and 10000 basis points");
  }
  return roundHalfUpDivision(BigInt(subtotal) * BigInt(discount.percent_bp), 10000);
}

export function calculateSaleTotals(options: TotalsOptions): SaleTotals {
  if (options.lines.length === 0) throw new Error("At least one sale item is required");
  if (options.lines.length > MAX_SALE_ITEMS) throw new Error("At most 100 sale items are allowed");
  const normalized = options.lines.map((line) => {
    if (!line.category_name.trim()) throw new Error("Sale item categories are required");
    if (!Number.isSafeInteger(line.qty) || line.qty < 1 || line.qty > MAX_QUANTITY) throw new Error("Quantity must be between 1 and 99");
    assertNonNegativePaise(line.unit_price_paise, "Unit price");
    if (line.unit_price_paise === 0) throw new Error("Unit price must be positive");
    if (line.unit_price_paise > MAX_UNIT_PRICE_PAISE) throw new Error("Unit price exceeds ₹10,00,00,000");
    if (!Number.isSafeInteger(line.gst_rate_bp) || line.gst_rate_bp < 0 || line.gst_rate_bp > MAX_GST_RATE_BP) throw new Error("GST rate must be between 0 and 5000 basis points");
    return { ...line, gross_paise: multiplyPaise(line.unit_price_paise, line.qty) };
  });
  const subtotal = addPaise(...normalized.map((line) => line.gross_paise));
  const discount = discountAmount(options.discount, subtotal);
  const allocations = allocateProportionally(normalized.map((line) => line.gross_paise), discount);
  const lines = normalized.map((line, index) => {
    const lineDiscount = allocations[index];
    const gst = options.gst_applied
      ? calculateGstLine({ gross_paise: line.gross_paise, discount_paise: lineDiscount, gst_rate_bp: line.gst_rate_bp }, options.tax_inclusive, options.tax_split)
      : {
          taxable_paise: line.gross_paise - lineDiscount,
          tax_paise: 0,
          cgst_paise: 0,
          sgst_paise: 0,
          igst_paise: 0,
          line_total_paise: line.gross_paise - lineDiscount
        };
    return { ...line, discount_paise: lineDiscount, ...gst };
  });
  const taxable = addPaise(...lines.map((line) => line.taxable_paise));
  const cgst = addPaise(...lines.map((line) => line.cgst_paise));
  const sgst = addPaise(...lines.map((line) => line.sgst_paise));
  const igst = addPaise(...lines.map((line) => line.igst_paise));
  const beforeRound = addPaise(...lines.map((line) => line.line_total_paise));
  const total = roundToNearestRupeePaise(beforeRound);

  return {
    subtotal_paise: subtotal,
    discount_paise: discount,
    taxable_paise: taxable,
    cgst_paise: cgst,
    sgst_paise: sgst,
    igst_paise: igst,
    round_off_paise: total - beforeRound,
    total_paise: total,
    lines
  };
}
