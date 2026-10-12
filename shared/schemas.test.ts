import { describe, expect, test } from "vitest";
import { customerListQuerySchema, saleListQuerySchema, shopInputSchema } from "./schemas";

describe("request query schemas", () => {
  test("bounds pagination and search input", () => {
    expect(customerListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(customerListQuerySchema.safeParse({ q: "x".repeat(161) }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ status: "pending" }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ unexpected: "value" }).success).toBe(false);
  });

  test("requires readable, valid shop invoice accents", () => {
    const base = { name: "Main shop", invoice_prefix: "MAIN", invoice_format: "{PREFIX}/{SEQ4}" };
    expect(shopInputSchema.safeParse({ ...base, invoice_accent: "#2563eb" }).success).toBe(true);
    expect(shopInputSchema.safeParse({ ...base, invoice_accent: "#nothex" }).success).toBe(false);
  });
});
