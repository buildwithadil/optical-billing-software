import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import * as schemas from "./schemas";
import { MAX_MONEY_PAISE, MAX_UNIT_PRICE_PAISE } from "./money";
import { accentForSurface, bestContrastText, contrastRatio } from "./theme";
import { normalizePrescription, validatePrescription } from "./rx";

const id = "00000000-0000-4000-8000-000000000001";
const customer = { name: "Asha Rao", phone: "9876543210" };
const shop = { name: "Main Shop", invoice_prefix: "MAIN", invoice_format: "{PREFIX}/{FY}/{SEQ4}" };
const user = { username: "asha.rao_1", name: "Asha Rao", role: "admin", password: "1234567890" };
const item = { category_name: "Frame", unit_price_paise: 10000, qty: 1 };
const payment = { id, method: "upi", amount_paise: 100 };
const sale = { id, shop_id: id, customer_id: id, items: [item], discount: { type: "amount", amount_paise: 0 } };
const rx = { rx_date: "2026-10-19", r_sph: 0, r_cyl: 0, r_add: 0, l_sph: 0, l_cyl: 0, l_add: 0 };

function accepts(schema: z.ZodType, values: unknown[]): void {
  for (const value of values) expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(true);
}

function rejects(schema: z.ZodType, values: unknown[]): void {
  for (const value of values) expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(false);
}

beforeEach(() => {
  vi.useFakeTimers();
  // It is already 19 October in India, while UTC is still 18 October.
  vi.setSystemTime(new Date("2026-10-18T20:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("phone normalization", () => {
  test.each([
    ["9876543210", "9876543210"],
    [" 98765 43210 ", "9876543210"],
    ["98-765-43210", "9876543210"],
    ["+919876543210", "9876543210"],
    ["+91 98765-43210", "9876543210"],
    ["919876543210", "9876543210"],
    ["91-98765 43210", "9876543210"],
    ["09876543210", "9876543210"],
    ["0-98765 43210", "9876543210"],
    ["6123456789", "6123456789"],
    ["7123456789", "7123456789"],
    ["8123456789", "8123456789"],
    // A ten-digit local number beginning with 91 must not lose that prefix.
    ["9123456789", "9123456789"]
  ])("normalizes %s", (input, expected) => {
    expect(schemas.phoneSchema.parse(input)).toBe(expected);
  });

  test("rejects invalid lengths, prefixes, starting digits, punctuation and letters", () => {
    rejects(schemas.phoneSchema, [
      "", " ", "987654", "987654321", "98765432100", "5123456789", "0123456789", "1234567890",
      "+1 9876543210", "+9876543210", "00919876543210", "+91 09876543210", "9109876543210",
      "91919876543210", "(98765)43210", "98765.43210", "98765/43210", "9876a43210", "98765\t43210",
      9876543210, null
    ]);
  });

  test("uses the same normalization for customer, alternate and shop phones", () => {
    const parsed = schemas.customerCreateSchema.parse({ ...customer, phone: "+91 98765-43210", alt_phone: "0-81234 56789" });
    expect(parsed.phone).toBe("9876543210");
    expect(parsed.alt_phone).toBe("8123456789");
    expect(schemas.shopInputSchema.parse({ ...shop, phone: "919876543210" }).phone).toBe("9876543210");
    expect(schemas.customerCreateSchema.safeParse({ ...customer, alt_phone: "123" }).success).toBe(false);
    expect(schemas.shopInputSchema.safeParse({ ...shop, phone: "123" }).success).toBe(false);
    for (const blank of [undefined, null, "", "   "]) {
      expect(schemas.customerCreateSchema.safeParse({ ...customer, alt_phone: blank }).success).toBe(true);
      expect(schemas.shopInputSchema.safeParse({ ...shop, phone: blank }).success).toBe(true);
    }
    expect(schemas.customerCreateSchema.safeParse({ ...customer, phone: "" }).success).toBe(false);
  });
});

describe("names, usernames and bounded text", () => {
  test("allows 2–60 name characters from the requested alphabet", () => {
    accepts(schemas.nameSchema, ["Al", "Anne-Marie O'Neil Jr.", "A".repeat(60), "  Asha Rao  "]);
    rejects(schemas.nameSchema, ["", "A", "A".repeat(61), "Asha1", "Asha_", "Asha@Rao", "Asha\nRao", "Asha\tRao", "..", " -- "]);
    expect(schemas.nameSchema.parse("  Asha Rao  ")).toBe("Asha Rao");
    for (const schema of [schemas.customerCreateSchema, schemas.shopInputSchema, schemas.userCreateSchema]) {
      const base = schema === schemas.customerCreateSchema ? customer : schema === schemas.shopInputSchema ? shop : user;
      expect(schema.safeParse({ ...base, name: "A".repeat(60) }).success).toBe(true);
      expect(schema.safeParse({ ...base, name: "Wrong123" }).success).toBe(false);
    }
    for (const field of ["legal_name", "upi_payee_name"]) {
      expect(schemas.shopInputSchema.safeParse({ ...shop, [field]: "Asha Rao" }).success).toBe(true);
      expect(schemas.shopInputSchema.safeParse({ ...shop, [field]: "Asha@Rao" }).success).toBe(false);
    }
    expect(schemas.prescriptionInputSchema.safeParse({ ...rx, doctor_name: "Dr. Asha Rao" }).success).toBe(true);
    expect(schemas.prescriptionInputSchema.safeParse({ ...rx, doctor_name: "Dr. Asha1" }).success).toBe(false);
  });

  test("requires 3–32 lowercase username characters", () => {
    accepts(schemas.usernameSchema, ["abc", "a1._-", "a".repeat(32), "  asha_1  "]);
    rejects(schemas.usernameSchema, ["", "ab", "a".repeat(33), "Asha", "asha rao", "asha@rao", "ésha"]);
    expect(schemas.userCreateSchema.safeParse({ ...user, username: "Admin" }).success).toBe(false);
  });

  test("caps addresses at 250, notes at 500 and other text at 120", () => {
    for (const [schema, maximum] of [[schemas.addressSchema, 250], [schemas.notesSchema, 500], [schemas.textSchema, 120]] as const) {
      accepts(schema, ["", "x".repeat(maximum)]);
      rejects(schema, ["x".repeat(maximum + 1)]);
    }
    for (const [schema, base, field, maximum] of [
      [schemas.customerCreateSchema, customer, "address", 250],
      [schemas.shopInputSchema, shop, "address", 250],
      [schemas.customerCreateSchema, customer, "notes", 500],
      [schemas.saleCreateSchema, sale, "notes", 500],
      [schemas.paymentCreateSchema, payment, "note", 500],
      [schemas.prescriptionInputSchema, rx, "notes", 500],
      ...["city", "state", "invoice_header", "invoice_footer", "invoice_terms", "invoice_format"].map((field) => [schemas.shopInputSchema, shop, field, 120] as const),
      ...["r_prism", "l_prism", "r_base", "l_base", "r_va", "l_va", "purpose"].map((field) => [schemas.prescriptionInputSchema, rx, field, 120] as const)
    ] as const) {
      expect(schema.safeParse({ ...base, [field]: "x".repeat(maximum) }).success, field).toBe(true);
      expect(schema.safeParse({ ...base, [field]: "x".repeat(maximum + 1) }).success, field).toBe(false);
    }
  });

  test("accepts optional email up to 120 characters and rejects invalid or overlong email", () => {
    const email120 = `${"a".repeat(60)}@${"b".repeat(55)}.com`;
    expect(email120.length).toBe(120);
    accepts(schemas.emailSchema, ["a@example.com", email120]);
    rejects(schemas.emailSchema, ["not-email", "a@", "@example.com", `${"a".repeat(61)}@${"b".repeat(55)}.com`]);
    for (const schema of [schemas.customerCreateSchema, schemas.shopInputSchema]) {
      const base = schema === schemas.customerCreateSchema ? customer : shop;
      for (const email of [undefined, null, "", "  ", email120]) expect(schema.safeParse({ ...base, email }).success).toBe(true);
      expect(schema.safeParse({ ...base, email: "bad" }).success).toBe(false);
      expect(schema.safeParse({ ...base, email: `${"a".repeat(61)}@${"b".repeat(55)}.com` }).success).toBe(false);
      expect(schema.parse({ ...base, email: "" }).email).toBeNull();
    }
  });

  test("bounds catalog and app names at 2–40, independent of personal-name characters", () => {
    for (const schema of [schemas.catalogNameSchema, schemas.lensNameSchema, schemas.appNameSchema]) {
      accepts(schema, ["AB", "Lens 1.5 / AR", "A".repeat(40)]);
      rejects(schema, ["", " A ", "A".repeat(41)]);
    }
    for (const schema of [schemas.categoryInputSchema, schemas.lensNameInputSchema]) {
      expect(schema.safeParse({ name: "X".repeat(40) }).success).toBe(true);
      expect(schema.safeParse({ name: "X".repeat(41) }).success).toBe(false);
    }
    const general = { appName: "Optical POS", defaultTaxInclusive: true, invoiceDefaultFormat: "{PREFIX}", invoiceDefaultPaperFormat: "A4" };
    expect(schemas.generalSettingsInputSchema.safeParse({ ...general, appName: "AB" }).success).toBe(true);
    expect(schemas.generalSettingsInputSchema.safeParse({ ...general, appName: "A" }).success).toBe(false);
    expect(schemas.generalSettingsInputSchema.safeParse({ ...general, appName: "A".repeat(41) }).success).toBe(false);
    expect(schemas.generalSettingsInputSchema.safeParse({ ...general, invoiceDefaultFormat: "x".repeat(121) }).success).toBe(false);
  });
});

describe("shop tax, location and payment identifiers", () => {
  test("validates the GSTIN structure and normalizes uppercase", () => {
    expect(schemas.gstinSchema.parse(" 27abcde1234f1z5 ")).toBe("27ABCDE1234F1Z5");
    accepts(schemas.gstinSchema, ["27ABCDE1234F1Z5", "09ABCDE1234FAZ9"]);
    rejects(schemas.gstinSchema, ["ABCDE1234F1Z5", "2AABCDE1234F1Z5", "27ABCD11234F1Z5", "27ABCDE123AF1Z5", "27ABCDE1234F0Z5", "27ABCDE1234F1X5", "27ABCDE1234F1Z!", "27ABCDE1234F1Z55"]);
    expect(schemas.shopInputSchema.parse({ ...shop, gstin: "27abcde1234f1z5" }).gstin).toBe("27ABCDE1234F1Z5");
    expect(schemas.shopInputSchema.safeParse({ ...shop, gstin: "bad" }).success).toBe(false);
    expect(schemas.shopInputSchema.parse({ ...shop, gstin: "" }).gstin).toBeNull();
  });

  test("requires two-digit state codes and six-digit nonzero-first pincodes", () => {
    accepts(schemas.stateCodeSchema, ["00", "09", "27"]);
    rejects(schemas.stateCodeSchema, ["9", "123", "MH", "1a"]);
    accepts(schemas.pincodeSchema, ["100000", "400001", "999999"]);
    rejects(schemas.pincodeSchema, ["000001", "12345", "1234567", "ABC123", "123 45"]);
    for (const state_code of ["27", "09", null, ""]) expect(schemas.customerCreateSchema.safeParse({ ...customer, state_code }).success).toBe(true);
    expect(schemas.customerCreateSchema.safeParse({ ...customer, state_code: "9" }).success).toBe(false);
    expect(schemas.shopInputSchema.safeParse({ ...shop, state_code: "27", pincode: "400001" }).success).toBe(true);
    expect(schemas.shopInputSchema.safeParse({ ...shop, state_code: "MH" }).success).toBe(false);
    expect(schemas.shopInputSchema.safeParse({ ...shop, pincode: "000001" }).success).toBe(false);
  });

  test("requires UPI name@handle and normalizes 2–10 uppercase alphanumeric prefixes", () => {
    accepts(schemas.upiVpaSchema, ["name@handle", "asha.rao-1_ok@bank", "1234567890@upi"]);
    rejects(schemas.upiVpaSchema, ["name", "@handle", "name@", "name@@bank", "name @bank", "name@bank!", "name/bad@bank", `${"a".repeat(117)}@upi`]);
    expect(schemas.invoicePrefixSchema.parse(" main1 ")).toBe("MAIN1");
    accepts(schemas.invoicePrefixSchema, ["AB", "A123456789"]);
    rejects(schemas.invoicePrefixSchema, ["A", "A1234567890", "A-B", "A B", "A_B", "ÅB"]);
    expect(schemas.shopInputSchema.safeParse({ ...shop, upi_vpa: "name@bank", invoice_prefix: "ab" }).success).toBe(true);
    expect(schemas.shopInputSchema.safeParse({ ...shop, upi_vpa: "invalid" }).success).toBe(false);
    expect(schemas.shopInputSchema.safeParse({ ...shop, invoice_prefix: "A-B" }).success).toBe(false);
  });
});

describe("password policies and confirmations", () => {
  test.each(["admin", "shopkeeper"] as const)("uses the %s minimum and 256-character maximum", (role) => {
    const minimum = role === "admin" ? 10 : 6;
    accepts(schemas.passwordSchemaForRole(role), ["1".repeat(minimum), "a".repeat(256)]);
    rejects(schemas.passwordSchemaForRole(role), ["1".repeat(minimum - 1), "a".repeat(257)]);
    expect(schemas.userCreateSchema.safeParse({ ...user, role, password: "1".repeat(minimum) }).success).toBe(true);
    expect(schemas.userCreateSchema.safeParse({ ...user, role, password: "1".repeat(minimum - 1) }).success).toBe(false);
  });

  test.each(["admin", "shopkeeper"] as const)("requires matching reset/change confirmation for %s", (role) => {
    const password = role === "admin" ? "1234567890" : "123456";
    const reset = schemas.createPasswordConfirmationSchema(role);
    expect(reset.parse({ password, confirm_password: password })).toEqual({ password, confirm_password: password });
    rejects(reset, [{ password }, { password, confirm_password: "different" }, { password: "short", confirm_password: "short" }]);
    const mismatch = reset.safeParse({ password, confirm_password: "different" });
    if (!mismatch.success) expect(mismatch.error.issues[0].path).toEqual(["confirm_password"]);
    const change = schemas.createChangePasswordInputSchema(role);
    expect(change.safeParse({ current_password: "x", new_password: password, confirm_password: password }).success).toBe(true);
    rejects(change, [
      { current_password: "x", new_password: password },
      { current_password: "x", new_password: password, confirm_password: "different" },
      { current_password: "", new_password: password, confirm_password: password },
      { current_password: "old", new_password: "short", confirm_password: "short" }
    ]);
    expect(schemas.createUserResetPasswordSchema(role).safeParse({ password, confirm_password: password }).success).toBe(true);
  });

  test("preserves setup fields and authenticates legacy credentials without the new policy", () => {
    const setup = { username: "admin", name: "Admin User", password: "AdminPassword123", setup_token: "setup-token" };
    expect(schemas.setupInputSchema.parse(setup)).toEqual(setup);
    expect(schemas.setupInputSchema.safeParse({ ...setup, setup_token: undefined }).success).toBe(false);
    expect(schemas.setupInputSchema.safeParse({ ...setup, password: "123456789" }).success).toBe(false);
    expect(schemas.loginInputSchema.safeParse({ username: "Legacy USER", password: "x" }).success).toBe(true);
    expect(schemas.loginInputSchema.safeParse({ username: "a", password: "1" }).success).toBe(true);
    rejects(schemas.loginInputSchema, [{ username: "", password: "x" }, { username: "admin", password: "" }]);
  });
});

describe("money, quantity, GST and discounts", () => {
  test("parses decimal rupees to exact bounded integer paise", () => {
    for (const [text, paise] of [["0", 0], ["0.01", 1], ["12.3", 1230], [" 12.34 ", 1234], ["1485000000000.00", MAX_MONEY_PAISE]] as const) {
      expect(schemas.rupeeTextSchema.parse(text)).toBe(paise);
    }
    rejects(schemas.rupeeTextSchema, ["", " ", "1e3", "-1", "+1", ".5", "1.", "1.001", "1,000", "NaN", "Infinity", "1485000000000.01", 1, null]);
    accepts(schemas.positiveRupeeTextSchema, ["0.01", "1"]);
    rejects(schemas.positiveRupeeTextSchema, ["0", "0.00"]);
    accepts(schemas.unitPriceTextSchema, ["0.01", "100000000.00"]);
    rejects(schemas.unitPriceTextSchema, ["0", "100000000.01"]);
  });

  test("requires positive item money and integer qty 1–99 within existing caps", () => {
    accepts(schemas.unitPricePaiseSchema, [1, MAX_UNIT_PRICE_PAISE]);
    rejects(schemas.unitPricePaiseSchema, [0, -1, 0.1, NaN, Infinity, MAX_UNIT_PRICE_PAISE + 1]);
    accepts(schemas.quantitySchema, [1, 99]);
    rejects(schemas.quantitySchema, [0, -1, 1.5, 100, "1"]);
    for (const qty of [1, 99]) expect(schemas.saleItemInputSchema.safeParse({ ...item, qty }).success).toBe(true);
    for (const qty of [0, 100, 1.5]) expect(schemas.saleItemInputSchema.safeParse({ ...item, qty }).success).toBe(false);
    for (const unit_price_paise of [1, MAX_UNIT_PRICE_PAISE]) expect(schemas.saleItemInputSchema.safeParse({ ...item, unit_price_paise }).success).toBe(true);
    for (const unit_price_paise of [0, -1, 0.1, MAX_UNIT_PRICE_PAISE + 1]) expect(schemas.saleItemInputSchema.safeParse({ ...item, unit_price_paise }).success).toBe(false);
    accepts(schemas.positiveMoneyPaiseSchema, [1, MAX_MONEY_PAISE]);
    rejects(schemas.positiveMoneyPaiseSchema, [0, -1, 0.5, MAX_MONEY_PAISE + 1]);
  });

  test("accepts GST 0–50 with at most two decimals and integer API basis points", () => {
    for (const [value, bp] of [["0", 0], ["0.01", 1], ["12.34", 1234], ["50", 5000], ["50.00", 5000]] as const) expect(schemas.gstPercentTextSchema.parse(value)).toBe(bp);
    rejects(schemas.gstPercentTextSchema, ["-0.01", "50.01", "12.345", "1e1", "12%", "", 12]);
    accepts(schemas.gstRateBpSchema, [0, 1, 5000]);
    rejects(schemas.gstRateBpSchema, [-1, 5001, 12.5, "1200"]);
    expect(schemas.saleItemInputSchema.safeParse({ ...item, gst_rate_bp: 5000 }).success).toBe(true);
    expect(schemas.saleItemInputSchema.safeParse({ ...item, gst_rate_bp: 5001 }).success).toBe(false);
    expect(schemas.saleItemInputSchema.parse(item).gst_rate_bp).toBe(0);
  });

  test("rejects discounts above subtotal and accepts equal/zero discounts", () => {
    for (const amount_paise of [0, 9999, 10000]) expect(schemas.saleCreateSchema.safeParse({ ...sale, discount: { type: "amount", amount_paise } }).success).toBe(true);
    const result = schemas.saleCreateSchema.safeParse({ ...sale, discount: { type: "amount", amount_paise: 10001 } });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual(["discount", "amount_paise"]);
    expect(schemas.discountFormSchema.parse({ type: "amount", value: "100.00", subtotal_paise: 10000 })).toEqual({ type: "amount", amount_paise: 10000 });
    expect(schemas.discountFormSchema.parse({ type: "percent", value: "100", subtotal_paise: 10000 })).toEqual({ type: "percent", percent_bp: 10000 });
    expect(schemas.discountFormSchema.parse({ type: "percent", value: "12.34", subtotal_paise: 10000 })).toEqual({ type: "percent", percent_bp: 1234 });
    rejects(schemas.discountFormSchema, [
      { type: "amount", value: "100.01", subtotal_paise: 10000 },
      { type: "amount", value: "-1", subtotal_paise: 10000 },
      { type: "amount", value: "1.001", subtotal_paise: 10000 },
      { type: "percent", value: "100.01", subtotal_paise: 10000 },
      { type: "percent", value: "0.001", subtotal_paise: 10000 }
    ]);
    accepts(schemas.saleDiscountSchema, [{ type: "amount", amount_paise: 0 }, { type: "percent", percent_bp: 10000 }]);
    rejects(schemas.saleDiscountSchema, [{ type: "amount", amount_paise: -1 }, { type: "amount", amount_paise: MAX_MONEY_PAISE + 1 }, { type: "percent", percent_bp: 10001 }, { type: "percent", percent_bp: 0.1 }]);
  });
});

describe("prescription ranges and dates", () => {
  test.each([
    ["r_sph", -20, 20], ["l_sph", -20, 20], ["r_cyl", -10, 10], ["l_cyl", -10, 10], ["r_add", 0, 4], ["l_add", 0, 4]
  ] as const)("validates %s range, quarter steps and finiteness", (field, min, max) => {
    const base = { ...rx, r_axis: 90, l_axis: 90 };
    for (const value of [min, max, min + 0.25]) expect(schemas.prescriptionInputSchema.safeParse({ ...base, [field]: value }).success).toBe(true);
    for (const value of [min - 0.25, max + 0.25, 0.1, NaN, Infinity, null, undefined]) expect(schemas.prescriptionInputSchema.safeParse({ ...base, [field]: value }).success).toBe(false);
  });

  test.each(["r", "l"] as const)("requires a whole 0–180 axis when %s CYL is nonzero", (eye) => {
    for (const axis of [0, 180, 90]) expect(schemas.prescriptionInputSchema.safeParse({ ...rx, [`${eye}_cyl`]: -0.5, [`${eye}_axis`]: axis }).success).toBe(true);
    for (const axis of [null, undefined, -1, 181, 90.5]) expect(schemas.prescriptionInputSchema.safeParse({ ...rx, [`${eye}_cyl`]: -0.5, [`${eye}_axis`]: axis }).success).toBe(false);
    expect(schemas.prescriptionInputSchema.safeParse(rx).success).toBe(true);
    expect(normalizePrescription({ ...rx, [`${eye}_axis`]: 90 })[`${eye}_axis`]).toBeNull();
  });

  test.each(["pd_total", "r_pd", "l_pd"])("bounds %s at 20–80 mm when present", (field) => {
    for (const value of [undefined, null, 20, 80, 62.5]) expect(schemas.prescriptionInputSchema.safeParse({ ...rx, [field]: value }).success).toBe(true);
    for (const value of [19.99, 80.01, NaN, Infinity, "62"]) expect(schemas.prescriptionInputSchema.safeParse({ ...rx, [field]: value }).success).toBe(false);
  });

  test("requires real nonfuture Rx dates and DOB using today's Indian calendar date", () => {
    expect(schemas.todayDateIST()).toBe("2026-10-19");
    accepts(schemas.nonFutureDateSchema, ["2000-02-29", "2026-10-19"]);
    rejects(schemas.nonFutureDateSchema, ["2026-10-20", "2025-02-29", "2026-02-30", "2026-13-01", "2026-00-01", "2026-10-00", "2026-1-01", "0000-01-01", "not-a-date"]);
    for (const date of ["2000-02-29", "2026-10-19"]) {
      expect(schemas.customerCreateSchema.safeParse({ ...customer, dob: date }).success).toBe(true);
      expect(schemas.prescriptionInputSchema.safeParse({ ...rx, rx_date: date }).success).toBe(true);
    }
    for (const date of ["2026-10-20", "2025-02-29", "2026-04-31"]) {
      expect(schemas.customerCreateSchema.safeParse({ ...customer, dob: date }).success).toBe(false);
      expect(schemas.prescriptionInputSchema.safeParse({ ...rx, rx_date: date }).success).toBe(false);
      expect(validatePrescription({ ...rx, rx_date: date }).rx_date).toBeTruthy();
    }
    expect(schemas.customerCreateSchema.safeParse({ ...customer, dob: null }).success).toBe(true);
    expect(schemas.prescriptionInputSchema.safeParse({ ...rx, rx_date: "" }).success).toBe(false);
  });
});

describe("payment references, cancellation and refund reasons", () => {
  test("accepts optional 4–12 alphanumeric UPI references", () => {
    accepts(schemas.upiRefSchema, ["1234", "aB09", "123456789012"]);
    rejects(schemas.upiRefSchema, ["123", "1234567890123", "12-34", "12 34", "123_4", "123!"]);
    for (const schema of [schemas.paymentCreateSchema, schemas.refundCreateSchema]) {
      const base = { ...payment, note: "Returned" };
      for (const upi_ref of [undefined, null, "", "1234", "Ab1234567890"]) expect(schema.safeParse({ ...base, upi_ref }).success).toBe(true);
      for (const upi_ref of ["123", "1234567890123", "12-34"]) expect(schema.safeParse({ ...base, upi_ref }).success).toBe(false);
      for (const amount_paise of [0, -1, 0.5, MAX_MONEY_PAISE + 1]) expect(schema.safeParse({ ...base, amount_paise }).success).toBe(false);
    }
    expect(schemas.saleCreateSchema.safeParse({ ...sale, first_payment: { ...payment, amount_paise: 0, upi_ref: "AB12" } }).success).toBe(true);
    expect(schemas.saleCreateSchema.safeParse({ ...sale, first_payment: { ...payment, upi_ref: "123" } }).success).toBe(false);
  });

  test("requires trimmed 3–500 character cancellation/refund reasons", () => {
    for (const value of ["abc", "x".repeat(500)]) {
      expect(schemas.cancelSaleSchema.safeParse({ reason: value }).success).toBe(true);
      expect(schemas.refundCreateSchema.safeParse({ ...payment, note: value }).success).toBe(true);
    }
    for (const value of [undefined, null, "", " ab ", "x".repeat(501)]) {
      expect(schemas.cancelSaleSchema.safeParse({ reason: value }).success).toBe(false);
      expect(schemas.refundCreateSchema.safeParse({ ...payment, note: value }).success).toBe(false);
    }
  });
});

describe("branding and logos", () => {
  test("requires valid six-digit hex and accessible theme/invoice accents", () => {
    accepts(schemas.hexColorSchema, ["#2563eb", "#FFFFFF", "#000000"]);
    rejects(schemas.hexColorSchema, ["#fff", "2563eb", "#GGGGGG", "#2563eb00", "red"]);
    accepts(schemas.invoiceAccentSchema, ["#2563eb", "#000000", "#ffffff"]);
    rejects(schemas.invoiceAccentSchema, ["red", "#nothex"]);
    accepts(schemas.themeAccentSchema, ["#2563eb", "#000000", "#ffffff"]);
    rejects(schemas.themeAccentSchema, ["#ff0000", "#nothex"]);
    for (const surface of ["light", "dark"] as const) {
      const accent = accentForSurface(schemas.themeAccentSchema.parse("#2563eb"), surface)!;
      expect(contrastRatio(accent, bestContrastText(accent)!)!).toBeGreaterThanOrEqual(4.5);
    }
    const theme = { appName: "Optical", accent: "#2563eb", radius: "soft", font: "system", defaultMode: "auto", logoDataUrl: null };
    expect(schemas.themeUpdateSchema.safeParse(theme).success).toBe(true);
    for (const appName of ["A", "A".repeat(41)]) expect(schemas.themeUpdateSchema.safeParse({ ...theme, appName }).success).toBe(false);
    expect(schemas.themeUpdateSchema.safeParse({ ...theme, accent: "invalid" }).success).toBe(false);
  });

  test("accepts only nonempty PNG/JPEG/WebP base64 data URLs no larger than 150 KB", () => {
    for (const mime of ["png", "jpg", "jpeg", "webp"]) expect(schemas.imageDataUrlSchema.safeParse(`data:image/${mime};base64,AAAA`).success).toBe(true);
    rejects(schemas.imageDataUrlSchema, [
      "data:image/gif;base64,AAAA", "data:image/svg+xml;base64,AAAA", "https://example.test/logo.png",
      "data:image/png;base64,", "data:image/png;base64,A", "data:image/png;base64,AAAA===", "data:image/png;base64,AA!A"
    ]);
    const header = "data:image/png;base64,";
    const image = header + "AAAA".repeat(Math.floor((schemas.MAX_LOGO_DATA_URL_LENGTH - header.length) / 4));
    expect(schemas.imageDataUrlSchema.safeParse(image).success).toBe(true);
    expect(schemas.imageDataUrlSchema.safeParse(`${image}AAAA`).success).toBe(false);
    expect(schemas.shopInputSchema.safeParse({ ...shop, logo_data_url: image }).success).toBe(true);
    expect(schemas.shopInputSchema.safeParse({ ...shop, logo_data_url: `${image}AAAA` }).success).toBe(true);
  });

  test("caps shop logos at 150 KiB decoded bytes without changing theme or brand limits", () => {
    const header = "data:image/png;base64,";
    const boundary = header + "AAAA".repeat(schemas.MAX_SHOP_LOGO_BYTES / 3);
    expect(schemas.shopInputSchema.safeParse({ ...shop, logo_data_url: boundary }).success).toBe(true);
    for (const suffix of ["AA==", "AAA=", "AAAA"]) {
      expect(schemas.shopLogoDataUrlSchema.safeParse(boundary + suffix).success).toBe(false);
    }
    expect(schemas.imageDataUrlSchema.safeParse(boundary).success).toBe(false);
    expect(schemas.brandLogoDataUrlSchema.safeParse(boundary).success).toBe(false);
    rejects(schemas.shopLogoDataUrlSchema, ["data:image/png;base64,", "data:image/png;base64,A", "data:image/svg+xml;base64,AAAA"]);
  });
});

describe("search and real date filters", () => {
  test("caps all search/filter text at 60 characters", () => {
    for (const schema of [schemas.customerListQuerySchema, schemas.saleListQuerySchema]) {
      expect(schema.safeParse({ q: "x".repeat(60) }).success).toBe(true);
      expect(schema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
    }
    expect(schemas.auditQuerySchema.safeParse({ action: "x".repeat(60) }).success).toBe(true);
    expect(schemas.auditQuerySchema.safeParse({ action: "x".repeat(61) }).success).toBe(false);
  });

  test("validates real calendar dates and ordered ranges on sales, reports and audit", () => {
    for (const schema of [schemas.saleListQuerySchema, schemas.reportQuerySchema, schemas.auditQuerySchema]) {
      for (const query of [{ from: "2024-02-29", to: "2024-03-01" }, { from: "2026-10-19", to: "2026-10-19" }]) expect(schema.safeParse(query).success).toBe(true);
      for (const query of [{ from: "2025-02-29" }, { to: "2026-04-31" }, { from: "2026-10-20", to: "2026-10-19" }, { from: "tomorrow" }]) expect(schema.safeParse(query).success).toBe(false);
    }
    expect(schemas.reportQuerySchema.safeParse({ date: "2024-02-29" }).success).toBe(true);
    expect(schemas.reportQuerySchema.safeParse({ date: "2025-02-29" }).success).toBe(false);
    expect(schemas.reportQuerySchema.safeParse({ date: "2026-10-20", to: "2026-10-19" }).success).toBe(false);
    expect(schemas.reportQuerySchema.safeParse({ date: "2026-10-01", from: "2026-10-20", to: "2026-10-19" }).success).toBe(false);
    expect(schemas.reportQuerySchema.safeParse({ to: "2026-10-18" }).success).toBe(false);
    expect(schemas.saleListQuerySchema.safeParse({ from: "2026-10-19T10:00:00+05:30", to: "2026-10-19T11:00:00+05:30" }).success).toBe(true);
    expect(schemas.saleListQuerySchema.safeParse({ from: "2026-10-19T23:00:00+05:30", to: "2026-10-19" }).success).toBe(true);
    expect(schemas.saleListQuerySchema.safeParse({ from: "2026-10-19T12:00:00Z", to: "2026-10-19T11:00:00Z" }).success).toBe(false);
    expect(schemas.saleListQuerySchema.safeParse({ from: "2026-02-30T00:00:00Z" }).success).toBe(false);
  });
});

describe("legacy-safe reads and partial inputs", () => {
  test("does not apply write restrictions to stored customers, shops, catalogs or settings", () => {
    const storedCustomer = { ...customer, id, name: "1", phone: "old-number", alt_phone: "bad", email: "bad", address: "x".repeat(501), state_code: "Maharashtra", dob: "2099-02-30", notes: "x".repeat(2000), created_at: "old", updated_at: "old" };
    expect(schemas.customerSchema.safeParse(storedCustomer).success).toBe(true);
    expect(schemas.customerCreateSchema.safeParse(storedCustomer).success).toBe(false);
    const storedShop = { ...shop, id, name: "Shop 1", legal_name: null, address: "x".repeat(501), city: null, state: null, state_code: "MH", pincode: "0", phone: "bad", email: "bad", gstin: "bad", tax_inclusive: true, upi_vpa: "bad", upi_payee_name: null, invoice_prefix: "invalid-prefix", logo_data_url: "old", invoice_accent: "old", invoice_header: null, invoice_footer: null, invoice_terms: null, paper_format: "A4", active: true, created_at: "old", updated_at: "old" };
    expect(schemas.shopSchema.safeParse(storedShop).success).toBe(true);
    expect(schemas.shopInputSchema.safeParse(storedShop).success).toBe(false);
    expect(schemas.lensNameListResponseSchema.safeParse({ lens_names: [{ id, name: "x".repeat(121), sort_order: 0, active: true }] }).success).toBe(true);
    expect(schemas.categoryListResponseSchema.safeParse({ categories: [{ id, name: "X", kind: "other", requires_rx: false, sort_order: 0, active: true }] }).success).toBe(true);
    expect(schemas.themeSchema.safeParse({ ...schemas.defaultTheme, appName: "x".repeat(121), accent: "old" }).success).toBe(true);
    expect(schemas.generalSettingsSchema.safeParse({ appName: "X", defaultTaxInclusive: true, invoiceDefaultFormat: "x".repeat(121), invoiceDefaultPaperFormat: "A4" }).success).toBe(true);
  });

  test("reads historical prescriptions without new range/date/text restrictions", () => {
    const stored = { ...rx, id, customer_id: id, r_sph: 25.1, l_cyl: null, r_add: 10, r_pd: 15, rx_date: "2099-02-30", doctor_name: "Dr.1", notes: "x".repeat(2000), created_by: null, created_at: "old" };
    expect(schemas.prescriptionResponseSchema.safeParse(stored).success).toBe(true);
    expect(schemas.prescriptionInputSchema.safeParse(stored).success).toBe(false);
  });

  test("validates and returns only sent patch fields without filling defaults", () => {
    expect(schemas.shopPatchSchema.parse({ id, active: false })).toEqual({ id, active: false });
    expect(schemas.customerPatchSchema.parse({ notes: "Updated" })).toEqual({ notes: "Updated" });
    expect(schemas.userPatchSchema.parse({ id, active: false })).toEqual({ id, active: false });
    expect(schemas.categoryPatchSchema.parse({ id, active: false })).toEqual({ id, active: false });
    expect(schemas.lensNamePatchSchema.parse({ id, sort_order: 1 })).toEqual({ id, sort_order: 1 });
    expect(schemas.shopPatchSchema.safeParse({ id, phone: "bad" }).success).toBe(false);
    expect(schemas.customerPatchSchema.safeParse({ name: "123" }).success).toBe(false);
    expect(schemas.userPatchSchema.safeParse({ id, name: "123" }).success).toBe(false);
    expect(schemas.categoryPatchSchema.safeParse({ id, name: "X" }).success).toBe(false);
    expect(schemas.lensNamePatchSchema.safeParse({ id, name: "X" }).success).toBe(false);
  });
});
