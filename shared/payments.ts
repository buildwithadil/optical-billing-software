import { assertNonNegativePaise, subtractPaise } from "./money";

/** Ledger balance is always total minus net receipts, even on cancelled invoices. */
export function paymentSummary(totalPaise: number, paidPaise: number, status: "active" | "cancelled") {
  assertNonNegativePaise(totalPaise, "Total");
  assertNonNegativePaise(paidPaise, "Paid");
  const balance = subtractPaise(totalPaise, paidPaise);
  return {
    paid_paise: paidPaise,
    balance_paise: balance,
    payment_status: status === "cancelled" ? "Cancelled" as const : balance === 0 ? "Paid" as const : "Due" as const
  };
}
