export type Paise = number;
// ₹10,00,00,000 per unit. Aggregate caps include the maximum exclusive GST.
export const MAX_UNIT_PRICE_PAISE = 10_000_000_000;
export const MAX_QUANTITY = 99;
export const MAX_SALE_ITEMS = 100;
export const MAX_GST_RATE_BP = 5000;
export const MAX_LINE_PAISE = 1_485_000_000_000;
export const MAX_MONEY_PAISE = 148_500_000_000_000;

export function assertPaise(value: number, label = "Amount"): Paise {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a safe integer number of paise`);
  return value;
}

export function assertNonNegativePaise(value: number, label = "Amount"): Paise {
  assertPaise(value, label);
  if (value < 0) throw new Error(`${label} cannot be negative`);
  return value;
}

export function addPaise(...values: number[]): Paise {
  return assertPaise(Number(values.reduce((total, value) => total + BigInt(assertPaise(value)), 0n)));
}

export function subtractPaise(left: number, right: number): Paise {
  return assertPaise(assertPaise(left) - assertPaise(right));
}

export function multiplyPaise(value: number, quantity: number): Paise {
  assertNonNegativePaise(value, "Unit price");
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error("Quantity must be a non-negative integer");
  const result = BigInt(value) * BigInt(quantity);
  return assertPaise(Number(result), "Line amount");
}

/** Convert a decimal rupee string to integer paise without using floating point. */
export function rupeesToPaise(value: string): Paise {
  const trimmed = value.trim();
  const match = /^(\d+)(?:\.(\d{0,2}))?$/u.exec(trimmed);
  if (!match) throw new Error("Amount must be a positive rupee amount with at most two decimals");

  const paise = BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Amount is too large");
  return assertPaise(Number(paise), "Amount");
}

/** Return a decimal rupee string suitable for an input control. */
export function paiseToRupees(value: number): string {
  assertPaise(value);
  const absolute = Math.abs(value);
  const formatted = `${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
  return value < 0 ? `-${formatted}` : formatted;
}

export function roundHalfUpDivision(numerator: number | bigint, denominator: number): number {
  // Products used for percentages/allocations are intermediates, not money amounts.
  if (typeof numerator === "number" && !Number.isSafeInteger(numerator)) throw new Error("Numerator must be a safe integer or bigint");
  if (!Number.isSafeInteger(denominator) || denominator <= 0) throw new Error("Denominator must be positive");
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  const rounded = n >= 0n ? (n + d / 2n) / d : -((-n + d / 2n) / d);
  return assertPaise(Number(rounded), "Calculated amount");
}

export function roundToNearestRupeePaise(value: number): Paise {
  assertPaise(value);
  const amount = BigInt(value);
  const rounded = amount >= 0n ? ((amount + 50n) / 100n) * 100n : -(((-amount + 50n) / 100n) * 100n);
  return assertPaise(Number(rounded), "Rounded amount");
}

export function formatINR(paise: number): string {
  assertPaise(paise);
  const negative = paise < 0;
  const absolute = Math.abs(paise);
  const rupees = Math.floor(absolute / 100).toString();
  const grouped = rupees.length <= 3
    ? rupees
    : `${rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${rupees.slice(-3)}`;
  const decimals = String(absolute % 100).padStart(2, "0");
  return `${negative ? "−" : ""}₹${grouped}.${decimals}`;
}
