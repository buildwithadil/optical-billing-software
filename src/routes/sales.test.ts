import { describe, expect, test, vi } from "vitest";
import { activeBrandLogoIds, responseSale, snapshotShop } from "./sales";
import type { Env } from "../types";

const shop = {
  id: "shop",
  name: "Main Shop",
  legal_name: null,
  address: null,
  city: null,
  state: null,
  state_code: null,
  pincode: null,
  phone: "9876543210",
  phone2: "02212345678",
  email: null,
  gstin: null,
  tax_inclusive: 1,
  upi_vpa: null,
  upi_payee_name: null,
  invoice_prefix: "MAIN",
  invoice_format: "{PREFIX}/{FY}/{SEQ4}",
  logo_data_url: null,
  invoice_accent: null,
  invoice_header: null,
  invoice_footer: null,
  invoice_terms: null,
  paper_format: "5X7" as const,
  active: 1
};

const sale = {
  id: "sale",
  shop_id: "shop",
  customer_id: "customer",
  prescription_id: null,
  delivery_date: null,
  logo_ids: "[]",
  fy: "26-27",
  seq: 1,
  invoice_no: "MAIN/26-27/0001",
  status: "active" as const,
  subtotal_paise: 1000,
  discount_paise: 0,
  taxable_paise: 1000,
  cgst_paise: 0,
  sgst_paise: 0,
  igst_paise: 0,
  round_off_paise: 0,
  total_paise: 1000,
  paid_paise: 0,
  gst_applied: 0,
  tax_inclusive: 1,
  shop_snapshot: JSON.stringify({ name: "Legacy Shop", paper_size: "A4" }),
  customer_snapshot: "{}",
  notes: null,
  created_by: "user",
  created_at: "2026-10-19T10:00:00.000Z",
  cancelled_by: null,
  cancelled_at: null,
  cancel_reason: null
};

describe("sale shop phone2 snapshots", () => {
  test("stores the second phone in new snapshots", () => {
    expect(snapshotShop(shop, "Biller")).toMatchObject({ phone: "9876543210", phone2: "02212345678", billed_by: "Biller" });
  });

  test("new snapshots reference the immutable logo without copying image bytes", () => {
    const snapshot = snapshotShop({ ...shop, logo_data_url: "large-image", logo_asset_id: "saved-logo" }, "Biller");
    expect(snapshot.logo_asset_id).toBe("saved-logo");
    expect(snapshot).not.toHaveProperty("logo_data_url");
  });

  test("keeps legacy snapshots readable and supplies a nullable phone2 response field", () => {
    const response = responseSale(sale, 0);
    expect(response.shop_snapshot).toMatchObject({ name: "Legacy Shop", paper_format: "A4", phone2: null });
    expect(response.shop_snapshot.billed_by).toBeNull();
    expect(JSON.parse(sale.shop_snapshot)).not.toHaveProperty("billed_by");
  });

  test("keeps the saved billed-by value rather than resolving a live user name", () => {
    const snapshot = JSON.stringify(snapshotShop(shop, "Original Biller"));
    expect(responseSale({ ...sale, shop_snapshot: snapshot }, 0).shop_snapshot.billed_by).toBe("Original Biller");
  });
});

describe("sale brand-logo selection", () => {
  test("uses visible legacy logos when no explicit logo list is supplied", async () => {
    const statements: string[] = [];
    const prepare = vi.fn((sql: string) => {
      statements.push(sql);
      return {
        all: vi.fn().mockResolvedValue({
          results: sql === "PRAGMA table_info(brand_logos)"
            ? [{ name: "id" }, { name: "name" }, { name: "logo_data_url" }, { name: "hidden" }, { name: "created_by" }, { name: "created_at" }]
            : [{ id: "legacy-logo" }]
        })
      };
    });

    await expect(activeBrandLogoIds({ DB: { prepare } } as unknown as Env)).resolves.toEqual(["legacy-logo"]);
    expect(statements.some((sql) => sql.includes("WHERE hidden = 0"))).toBe(true);
  });
});
