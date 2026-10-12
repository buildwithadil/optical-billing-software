import { describe, expect, test } from "vitest";
import { buildUpiLink } from "./upi";

describe("UPI link builder", () => {
  test("formats paise as INR and URL-encodes every value", () => {
    const link = buildUpiLink({ vpa: "shop name@upi", name: "Main & Shop", amountPaise: 12345, note: "INV/26-27/0001" });
    const url = new URL(link);
    expect(url.protocol).toBe("upi:");
    expect(url.hostname).toBe("pay");
    expect(url.searchParams.get("pa")).toBe("shop name@upi");
    expect(url.searchParams.get("pn")).toBe("Main & Shop");
    expect(url.searchParams.get("am")).toBe("123.45");
    expect(url.searchParams.get("cu")).toBe("INR");
    expect(url.searchParams.get("tn")).toBe("INV/26-27/0001");
  });

  test("rejects a missing VPA", () => {
    expect(() => buildUpiLink({ vpa: "", name: "Shop", amountPaise: 100, note: "Sale" })).toThrow("UPI ID");
  });

  test("uses exactly two decimals, trims display values, and preserves encoded note data", () => {
    const link = buildUpiLink({ vpa: " shop@upi ", name: " Main Shop ", amountPaise: 7, note: " Invoice #1 & advance " });
    expect(link).toContain("pa=shop%40upi");
    expect(link).toContain("pn=Main+Shop");
    expect(link).toContain("am=0.07");
    expect(link).toContain("tn=Invoice+%231+%26+advance");
  });

  test("rejects non-integer paise", () => {
    expect(() => buildUpiLink({ vpa: "shop@upi", name: "Shop", amountPaise: 1.5, note: "Sale" })).toThrow();
  });
});
