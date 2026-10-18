import { describe, expect, test } from "vitest";
import { createUserFormSchema, itemEditorFormSchema, paymentTextFormSchema, refundTextFormSchema, setupFormSchema } from "./form-schemas";
import { issuesToFields, trimFormValues } from "./form-validation";

const id = "00000000-0000-4000-8000-000000000001";
const item = { category_id: id, category_name: "Frame", lens_name: "Blue cut", qty: "2", unit_price_paise: "125.50", gst_rate_bp: "18.25" };

describe("shared-schema form adapters", () => {
  test("parses setup text and confirmations without trimming the password or setup token", () => {
    const parsed = setupFormSchema.parse(trimFormValues({
      username: "  admin_1  ", name: "  Asha Rao  ", password: " password123 ", confirm_password: " password123 ", setup_token: " token "
    }));
    expect(parsed).toEqual({ username: "admin_1", name: "Asha Rao", password: " password123 ", confirm_password: " password123 ", setup_token: " token " });
    const result = setupFormSchema.safeParse({ username: "admin_1", name: "Asha Rao", password: "password123", confirm_password: "different123", setup_token: "token" });
    expect(result.success).toBe(false);
    if (!result.success) expect(issuesToFields(result.error.issues).confirm_password).toBeTruthy();
  });

  test("composes user creation with shared role-aware password and confirmation rules", () => {
    const shopkeeper = { username: "asha_1", name: "Asha Rao", role: "shopkeeper", password: "123456", confirm_password: "123456" };
    expect(createUserFormSchema("shopkeeper").parse(shopkeeper)).toMatchObject({ ...shopkeeper, shop_ids: [] });
    expect(createUserFormSchema("admin").safeParse({ ...shopkeeper, role: "admin" }).success).toBe(false);
    expect(createUserFormSchema("admin").safeParse({ ...shopkeeper, role: "admin", password: "1234567890", confirm_password: "1234567890" }).success).toBe(true);
    const mismatch = createUserFormSchema("shopkeeper").safeParse({ ...shopkeeper, confirm_password: "654321" });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) expect(issuesToFields(mismatch.error.issues).confirm_password).toBeTruthy();
  });

  test("converts item text to the API's integer quantity, paise and basis points", () => {
    expect(itemEditorFormSchema.parse(trimFormValues(item))).toEqual({
      category_id: id, category_name: "Frame", lens_name: "Blue cut", qty: 2, unit_price_paise: 12550, gst_rate_bp: 1825
    });
  });

  test.each([
    ["qty", "1.5"], ["qty", "100"], ["unit_price_paise", "0"], ["unit_price_paise", "10.123"], ["gst_rate_bp", "50.01"]
  ])("rejects invalid item %s inline", (field, value) => {
    const result = itemEditorFormSchema.safeParse({ ...item, [field]: value });
    expect(result.success).toBe(false);
    if (!result.success) expect(issuesToFields(result.error.issues)[field]).toBeTruthy();
  });

  test("permits zero only in the unpaid-sale path and validates an optional UPI reference", () => {
    const payment = { id, method: "upi", amount_paise: "0", upi_ref: null };
    expect(paymentTextFormSchema(true).parse(payment)).toMatchObject({ amount_paise: 0 });
    expect(paymentTextFormSchema(false).safeParse(payment).success).toBe(false);
    expect(paymentTextFormSchema(false).parse({ ...payment, amount_paise: "10.25", upi_ref: "AB1234" })).toMatchObject({ amount_paise: 1025, upi_ref: "AB1234" });
    const invalidRef = paymentTextFormSchema(false).safeParse({ ...payment, amount_paise: "10.25", upi_ref: "bad!" });
    expect(invalidRef.success).toBe(false);
    if (!invalidRef.success) expect(issuesToFields(invalidRef.error.issues).upi_ref).toBeTruthy();
  });

  test("keeps refund reasons required after converting the amount text", () => {
    const refund = { id, method: "cash", amount_paise: "100.01", note: "  Returned item  " };
    expect(refundTextFormSchema.parse(trimFormValues(refund))).toMatchObject({ amount_paise: 10001, note: "Returned item" });
    expect(refundTextFormSchema.safeParse({ ...refund, note: undefined }).success).toBe(false);
    expect(refundTextFormSchema.safeParse({ ...refund, note: "no" }).success).toBe(false);
    expect(refundTextFormSchema.safeParse({ ...refund, amount_paise: "0" }).success).toBe(false);
  });
});
