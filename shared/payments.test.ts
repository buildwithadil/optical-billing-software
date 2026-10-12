import { describe, expect, test } from "vitest";
import { paymentSummary } from "./payments";

describe("payment summaries", () => {
  test("derives due and paid statuses from the ledger", () => {
    expect(paymentSummary(10000, 3000, "active")).toEqual({ paid_paise: 3000, balance_paise: 7000, payment_status: "Due" });
    expect(paymentSummary(10000, 10000, "active")).toEqual({ paid_paise: 10000, balance_paise: 0, payment_status: "Paid" });
  });

  test("cancelled sales always display cancelled while retaining the ledger paid amount", () => {
    expect(paymentSummary(10000, 3000, "cancelled")).toEqual({ paid_paise: 3000, balance_paise: 7000, payment_status: "Cancelled" });
  });
});
