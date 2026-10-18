import { describe, expect, test } from "vitest";
import { customerCreateSchema, saleCreateSchema, shopInputSchema, todayDateIST } from "../../shared/schemas";

const id = "00000000-0000-4000-8000-000000000001";
const secondId = "00000000-0000-4000-8000-000000000002";
const sale = {
  id,
  shop_id: id,
  customer_id: id,
  items: [{ category_name: "Frame", qty: 1, unit_price_paise: 1000 }],
  discount: { type: "amount" as const, amount_paise: 0 }
};
const shop = { name: "Main Shop", invoice_prefix: "MAIN", invoice_format: "{PREFIX}/{FY}/{SEQ4}" };

describe("invoice-v2 backend validation", () => {
  test("validates separate shop phones without widening customer phone rules", () => {
    expect(shopInputSchema.parse({ ...shop, phone: "+91 98765-43210", phone2: "022-12345678" })).toMatchObject({ phone: "9876543210", phone2: "2212345678" });
    expect(shopInputSchema.parse({ ...shop, phone: "8123456789", phone2: "91234567" })).toMatchObject({ phone: "8123456789", phone2: "91234567" });
    expect(shopInputSchema.safeParse({ ...shop, phone: "9876543210,8123456789" }).success).toBe(false);
    expect(shopInputSchema.safeParse({ ...shop, phone: "9876543210", phone2: "9876543210" }).success).toBe(false);
    expect(shopInputSchema.safeParse({ ...shop, phone: "123456" }).success).toBe(false);
    expect(shopInputSchema.safeParse({ ...shop, phone: "letters" }).success).toBe(false);
    expect(customerCreateSchema.safeParse({ name: "Asha Rao", phone: "9876543210/8123456789" }).success).toBe(false);
    expect(customerCreateSchema.safeParse({ name: "Asha Rao", phone: "022-12345678" }).success).toBe(false);
  });

  test("validates optional delivery dates and snapshots unique logo IDs", () => {
    const today = todayDateIST();
    const parsed = saleCreateSchema.parse({ ...sale, delivery_date: today, logo_ids: [secondId, id] });
    expect(parsed.delivery_date).toBe(today);
    expect(parsed.logo_ids).toEqual([secondId, id]);
    expect(Object.hasOwn(saleCreateSchema.parse(sale), "logo_ids")).toBe(false);
    expect(saleCreateSchema.parse({ ...sale, logo_ids: [] }).logo_ids).toEqual([]);
    expect(saleCreateSchema.safeParse({ ...sale, delivery_date: "2000-01-01" }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...sale, delivery_date: "2026-02-30" }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...sale, logo_ids: [id, id] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...sale, logo_ids: ["not-a-uuid"] }).success).toBe(false);
  });
});
