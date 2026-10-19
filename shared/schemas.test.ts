import { describe, expect, test } from "vitest";
import { categoryPatchSchema, customerListQuerySchema, lensNameInputSchema, saleCreateSchema, saleItemInputSchema, saleListQuerySchema, shopInputSchema, shopPatchSchema } from "./schemas";
import { MAX_MONEY_PAISE } from "./money";

describe("request query schemas", () => {
  test("bounds pagination and search input", () => {
    expect(customerListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(customerListQuerySchema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ match: "name_invoice" }).success).toBe(true);
    expect(saleListQuerySchema.safeParse({ match: "phone" }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ status: "pending" }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ unexpected: "value" }).success).toBe(false);
  });

  test("requires readable, valid shop invoice accents", () => {
    const base = { name: "Main shop", invoice_prefix: "MAIN", invoice_format: "{PREFIX}/{SEQ4}" };
    expect(shopInputSchema.safeParse({ ...base, invoice_accent: "#2563eb" }).success).toBe(true);
    expect(shopInputSchema.safeParse({ ...base, invoice_accent: "#nothex" }).success).toBe(false);
    expect(shopInputSchema.parse(base).paper_format).toBe("5X7");
    expect(shopInputSchema.safeParse({ ...base, paper_format: "A4" }).success).toBe(true);
  });

  test("keeps partial shop and category patches partial", () => {
    expect(shopPatchSchema.parse({ id: "00000000-0000-4000-8000-000000000001", name: "Renamed" })).toEqual({ id: "00000000-0000-4000-8000-000000000001", name: "Renamed" });
    expect(categoryPatchSchema.parse({ id: "00000000-0000-4000-8000-000000000002", name: "Lens" })).toEqual({ id: "00000000-0000-4000-8000-000000000002", name: "Lens" });
  });

  test("bounds item quantity and unit price", () => {
    const base = { category_name: "Frame", qty: 1, unit_price_paise: 1, gst_rate_bp: 0 };
    expect(saleItemInputSchema.safeParse({ ...base, qty: 99 }).success).toBe(true);
    expect(saleItemInputSchema.safeParse({ ...base, qty: 100 }).success).toBe(false);
    expect(saleItemInputSchema.safeParse({ ...base, unit_price_paise: 100_000_000_001 }).success).toBe(false);
  });

  test("defaults typed GST to zero and permits the bounded maximum sale payment", () => {
    const item = { category_name: "Frame", qty: 99, unit_price_paise: 10_000_000_000 };
    const sale = saleCreateSchema.safeParse({
      id: "00000000-0000-4000-8000-000000000001",
      shop_id: "00000000-0000-4000-8000-000000000002",
      customer_id: "00000000-0000-4000-8000-000000000003",
      items: Array.from({ length: 100 }, () => item),
      discount: { type: "amount", amount_paise: 0 },
      first_payment: { id: "00000000-0000-4000-8000-000000000004", method: "cash", amount_paise: MAX_MONEY_PAISE }
    });
    expect(sale.success).toBe(true);
    if (sale.success) expect(sale.data.items[0].gst_rate_bp).toBe(0);
  });

  test("accepts a sale without a prescription", () => {
    const sale = saleCreateSchema.safeParse({
      id: "00000000-0000-4000-8000-000000000001",
      shop_id: "00000000-0000-4000-8000-000000000002",
      customer_id: "00000000-0000-4000-8000-000000000003",
      items: [{ category_name: "Lens", lens_name: "Clear", qty: 1, unit_price_paise: 1000 }],
      discount: { type: "amount", amount_paise: 0 },
      prescription_id: null
    });
    expect(sale.success).toBe(true);
  });

  test("rejects item names and HSN from the new sale request", () => {
    expect(saleItemInputSchema.safeParse({ category_name: "Frame", name: "Old item", qty: 1, unit_price_paise: 100 }).success).toBe(false);
    expect(saleItemInputSchema.safeParse({ category_name: "Frame", hsn: "9001", qty: 1, unit_price_paise: 100 }).success).toBe(false);
  });

  test("accepts a bounded lens name and defaults quantity", () => {
    const item = saleItemInputSchema.parse({ category_name: "Lens", lens_name: "  Clear  ", unit_price_paise: 100 });
    expect(item.lens_name).toBe("Clear");
    expect(item.qty).toBe(1);
    expect(lensNameInputSchema.safeParse({ name: "Clear" }).success).toBe(true);
  });
});
