export type Paise = number;

export function assertPaise(value: number, label = "Amount"): Paise {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be an integer number of paise`);
  return value;
}

export function assertNonNegativePaise(value: number, label = "Amount"): Paise {
  assertPaise(value, label);
  if (value < 0) throw new Error(`${label} cannot be negative`);
  return value;
}

export function addPaise(...values: number[]): Paise {
  return assertPaise(values.reduce((total, value) => total + assertPaise(value), 0));
}

export function subtractPaise(left: number, right: number): Paise {
  return assertPaise(assertPaise(left) - assertPaise(right));
}

export function multiplyPaise(value: number, quantity: number): Paise {
  assertNonNegativePaise(value, "Unit price");
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error("Quantity must be a non-negative integer");
  return assertPaise(value * quantity, "Line amount");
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

export function roundHalfUpDivision(numerator: number, denominator: number): number {
  assertPaise(numerator, "Numerator");
  if (!Number.isSafeInteger(denominator) || denominator <= 0) throw new Error("Denominator must be positive");
  if (numerator >= 0) return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
  return -Math.floor((-numerator + Math.floor(denominator / 2)) / denominator);
}

export function roundToNearestRupeePaise(value: number): Paise {
  assertPaise(value);
  if (value >= 0) return Math.floor((value + 50) / 100) * 100;
  return -Math.floor((-value + 50) / 100) * 100;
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
