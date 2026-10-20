import { z } from "zod";
import { hasAccessibleAccent, hasThemeAccentContrast, isDangerHue } from "./theme";
import { MAX_GST_RATE_BP, MAX_MONEY_PAISE, MAX_QUANTITY, MAX_SALE_ITEMS, MAX_UNIT_PRICE_PAISE } from "./money";
import { paperFormatSchema } from "./paper-format";

// Input rules live here so the Worker and forms use the same validation.
// Response schemas below deliberately describe stored data without these rules.
export const nameSchema = z.string().trim().min(2).max(60)
  .regex(/^[a-zA-Z .'-]+$/u, "Use letters, spaces, periods, apostrophes, or hyphens")
  .refine((value) => /[a-zA-Z]/u.test(value), "Enter a name containing letters");
export const usernameSchema = z.string().trim().min(3).max(32)
  .regex(/^[a-z0-9._-]+$/u, "Use lowercase letters, digits, periods, underscores, or hyphens");
export const textSchema = z.string().trim().max(120);
export const addressSchema = z.string().trim().max(250);
export const notesSchema = z.string().trim().max(500);
export const catalogNameSchema = z.string().trim().min(2).max(40);
export const appNameSchema = z.string().trim().min(2).max(40);

export function normalizePhone(value: string): string {
  const compact = value.trim().replace(/[ -]/gu, "");
  if (/^\+91\d{10}$/u.test(compact)) return compact.slice(3);
  if (/^91\d{10}$/u.test(compact)) return compact.slice(2);
  if (/^0\d{10}$/u.test(compact)) return compact.slice(1);
  return compact;
}

export const phoneSchema = z.string().trim().max(40).transform(normalizePhone)
  .pipe(z.string().regex(/^[6-9]\d{9}$/u, "Enter a 10-digit mobile number"));
const optionalField = <S extends z.ZodType>(schema: S) => z.union([
  schema, z.string().trim().length(0).transform(() => null)
]).nullable().optional();
export const optionalPhoneSchema = optionalField(phoneSchema);
/** A shop contact is one mobile or one STD-coded landline; customers stay mobile-only. */
export function normalizeShopPhone(value: string): string {
  const compact = value.trim().replace(/[ -]/gu, "");
  if (/^\+91\d{10}$/u.test(compact)) return compact.slice(3);
  if (/^91\d{10}$/u.test(compact)) return compact.slice(2);
  if (/^0\d{8,12}$/u.test(compact)) return compact.slice(1);
  return compact;
}
export const shopPhoneSchema = z.string().trim().max(20).transform((value, ctx) => {
  const compact = value.replace(/[ -]/gu, "");
  const normalized = normalizeShopPhone(value);
  const mobile = /^[6-9]\d{9}$/u.test(normalized);
  const landline = /^\d{8,12}$/u.test(normalized);
  if (!mobile && !landline) {
    ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile or an 8–12 digit landline number" });
    return z.NEVER;
  }
  return normalized;
});
export const optionalShopPhoneSchema = optionalField(shopPhoneSchema);
export const emailSchema = z.string().trim().max(120).email("Enter a valid email address");
export const optionalEmailSchema = optionalField(emailSchema);
export const gstinSchema = z.string().trim().toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/u, "Enter a valid 15-character GSTIN");
export const stateCodeSchema = z.string().trim().regex(/^\d{2}$/u, "Use a two-digit state code");
export const pincodeSchema = z.string().trim().regex(/^[1-9]\d{5}$/u, "Use a six-digit pincode not starting with zero");
export const upiVpaSchema = textSchema.regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*$/u, "Use a UPI ID such as name@handle");
export const invoicePrefixSchema = z.string().trim().toUpperCase().min(2).max(10)
  .regex(/^[A-Z0-9]+$/u, "Use 2–10 uppercase letters or digits");
export const upiRefSchema = z.string().trim().min(4).max(12)
  .regex(/^[a-zA-Z0-9]+$/u, "Use 4–12 letters or digits");
export const reasonSchema = notesSchema.min(3, "Enter a reason of at least 3 characters");
export const searchTextSchema = z.string().trim().max(60);

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function todayDateIST(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export const dateSchema = z.string().refine(isRealDate, "Enter a real date in YYYY-MM-DD format");
export const nonFutureDateSchema = dateSchema.refine((value) => value <= todayDateIST(), "Date cannot be in the future");
export const deliveryDateSchema = dateSchema.refine((value) => value >= todayDateIST(), "Delivery date cannot be before today");
export const dobSchema = nonFutureDateSchema;
// Sales historically accept either calendar days (IST) or ISO timestamps.
export const dateFilterSchema = z.union([
  dateSchema,
  z.iso.datetime({ offset: true }).refine((value) => isRealDate(value.slice(0, 10)), "Enter a real date")
]);

function dateRangeOrder(input: { from?: string; to?: string }, ctx: z.RefinementCtx): void {
  if (!input.from || !input.to) return;
  const from = Date.parse(input.from.length === 10 ? `${input.from}T00:00:00+05:30` : input.from);
  const to = Date.parse(input.to.length === 10 ? `${input.to}T23:59:59.999+05:30` : input.to);
  if (from > to) ctx.addIssue({ code: "custom", path: ["to"], message: "To date must be on or after from date" });
}

function decimalTextSchema(maximum: number, label: string) {
  return z.string().trim().max(32)
    .regex(/^\d+(?:\.\d{1,2})?$/u, `${label} must have at most two decimal places`)
    .transform((value) => {
      const [whole, fraction = ""] = value.split(".");
      return Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
    })
    .pipe(z.number().int().min(0).max(maximum, `${label} exceeds the supported limit`));
}

/** Parses plain decimal rupees to integer paise; zero is allowed for discounts/advances. */
export const rupeeTextSchema = decimalTextSchema(MAX_MONEY_PAISE, "Amount");
export const positiveRupeeTextSchema = rupeeTextSchema.refine((value) => value > 0, "Amount must be positive");
export const unitPriceTextSchema = positiveRupeeTextSchema.refine((value) => value <= MAX_UNIT_PRICE_PAISE, "Unit price exceeds ₹10,00,00,000");
/** Parses a 0–50 decimal percentage to integer basis points. */
export const gstPercentTextSchema = decimalTextSchema(MAX_GST_RATE_BP, "GST percentage");
export const discountPercentTextSchema = decimalTextSchema(10000, "Discount percentage");
export const moneyPaiseSchema = z.number().int().min(0).max(MAX_MONEY_PAISE);
export const positiveMoneyPaiseSchema = moneyPaiseSchema.positive();
export const unitPricePaiseSchema = z.number().int().positive().max(MAX_UNIT_PRICE_PAISE);
export const quantitySchema = z.number().int().min(1).max(MAX_QUANTITY);
export const gstRateBpSchema = z.number().int().min(0).max(MAX_GST_RATE_BP);

export const roleSchema = z.enum(["admin", "shopkeeper"]);
export type PasswordRole = z.infer<typeof roleSchema>;
// Existing credentials are checked for presence only, never against a new-password policy.
const existingPasswordSchema = z.string().min(1).max(256);
export function passwordSchemaForRole(role: PasswordRole) {
  return z.string().min(role === "admin" ? 10 : 6, role === "admin"
    ? "Admin passwords must be at least 10 characters"
    : "Shopkeeper passwords or PINs must be at least 6 characters or digits").max(256);
}

function confirmPassword(password: string, confirmation: string, ctx: z.RefinementCtx): void {
  if (password !== confirmation) ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "Passwords must match" });
}

/** Reset form/body: { password, confirm_password }. Role comes from the target user. */
export function createPasswordConfirmationSchema(role: PasswordRole) {
  return z.object({ password: passwordSchemaForRole(role), confirm_password: existingPasswordSchema })
    .strict().superRefine((input, ctx) => confirmPassword(input.password, input.confirm_password, ctx));
}
export const createUserResetPasswordSchema = createPasswordConfirmationSchema;

/** Change form/body: { current_password, new_password, confirm_password }. */
export function createChangePasswordInputSchema(role: PasswordRole) {
  return z.object({
    current_password: existingPasswordSchema,
    new_password: passwordSchemaForRole(role),
    confirm_password: existingPasswordSchema
  }).strict().superRefine((input, ctx) => confirmPassword(input.new_password, input.confirm_password, ctx));
}

export const loginInputSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: existingPasswordSchema
});

export const setupInputSchema = z.object({
  username: usernameSchema,
  name: nameSchema,
  password: passwordSchemaForRole("admin"),
  setup_token: z.string().min(1).max(256)
});

// Role-specific callers should use the factories above; these use the lowest role minimum.
export const changePasswordInputSchema = createChangePasswordInputSchema("shopkeeper");

export const publicUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  name: z.string(),
  role: z.enum(["admin", "shopkeeper"])
});

export const publicShopSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  state_code: z.string().nullable(),
  phone: z.string().nullable(),
  phone2: z.string().nullable().optional(),
  gst_applied: z.boolean(),
  tax_inclusive: z.boolean(),
  upi_vpa: z.string().nullable(),
  upi_payee_name: z.string().nullable()
});

export const setupStatusSchema = z.object({
  open: z.boolean()
});

export const loginResponseSchema = z.object({
  user: publicUserSchema
});

export const authMeResponseSchema = z.object({
  user: publicUserSchema,
  shops: z.array(publicShopSchema)
});

export const authSessionResponseSchema = z.object({
  user: publicUserSchema.nullable()
});

export const themeSchema = z.object({
  appName: z.string(),
  accent: z.string(),
  accentContrast: z.string(),
  radius: z.enum(["soft", "round"]),
  font: z.enum(["system", "inter"]),
  defaultMode: z.enum(["auto", "light", "dark"]),
  logoDataUrl: z.string().nullable()
});

export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>;
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;
export type AuthSessionResponse = z.infer<typeof authSessionResponseSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
export type LoginResponse = z.infer<typeof loginResponseSchema>;
export type PublicShop = z.infer<typeof publicShopSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type SetupInput = z.infer<typeof setupInputSchema>;
export type SetupStatus = z.infer<typeof setupStatusSchema>;
export type Theme = z.infer<typeof themeSchema>;

export const defaultTheme: Theme = {
  appName: "<NAME>",
  accent: "#2563eb",
  accentContrast: "#ffffff",
  radius: "soft",
  font: "system",
  defaultMode: "auto",
  logoDataUrl: null
};

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/iu, "Use a six-digit hex colour");
export const invoiceAccentSchema = hexColorSchema.refine(hasAccessibleAccent, {
  message: "Choose an invoice accent with readable contrast"
});

export const MAX_LOGO_DATA_URL_LENGTH = 150 * 1024;
export const MAX_BRAND_LOGO_DATA_URL_LENGTH = 40 * 1024;
export const imageDataUrlSchema = z
  .string()
  .max(MAX_LOGO_DATA_URL_LENGTH, "Logo data URL must be 150 KB or smaller")
  .regex(/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/]+={0,2}$/iu, "Use a PNG, JPEG, or WebP base64 data URL")
  .refine((value) => value.slice(value.indexOf(",") + 1).length % 4 === 0, "Use valid base64 image data");

/** Shop uploads limit decoded image bytes, not base64 expansion. Theme/brand limits stay unchanged. */
export const MAX_SHOP_LOGO_BYTES = 150 * 1024;
export const shopLogoDataUrlSchema = z.string()
  .max(4 * Math.ceil(MAX_SHOP_LOGO_BYTES / 3) + 32, "Logo must be 150 KiB or smaller")
  .regex(/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/]+={0,2}$/iu, "Use a PNG, JPEG, or WebP image")
  .refine((value) => value.slice(value.indexOf(",") + 1).length % 4 === 0, "Use valid base64 image data")
  .refine((value) => {
    const payload = value.slice(value.indexOf(",") + 1);
    const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
    return payload.length / 4 * 3 - padding <= MAX_SHOP_LOGO_BYTES;
  }, "Logo must be 150 KiB or smaller");

export const brandLogoNameSchema = catalogNameSchema;
export const brandLogoDataUrlSchema = imageDataUrlSchema.max(MAX_BRAND_LOGO_DATA_URL_LENGTH, "Brand logo data URL must be 40 KB or smaller");
export const brandLogoInputSchema = z.object({
  name: brandLogoNameSchema,
  data_url: brandLogoDataUrlSchema,
  sort_order: z.number().int().min(-100000).max(100000).default(0),
  active: z.boolean().default(true)
}).strict();
export const brandLogoPatchSchema = z.object({
  id: z.string().uuid(),
  name: brandLogoNameSchema.optional(),
  active: z.boolean().optional(),
  sort_order: z.number().int().min(-100000).max(100000).optional()
}).strict().refine((input) => input.name !== undefined || input.active !== undefined || input.sort_order !== undefined, {
  message: "Provide name, active, or sort_order to update"
});
export const brandLogoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  data_url: z.string(),
  sort_order: z.number().int(),
  active: z.boolean(),
  created_at: z.string()
});
export const brandLogoListResponseSchema = z.object({ brand_logos: z.array(brandLogoSchema) });

export const removalResponseSchema = z.object({
  ok: z.literal(true),
  outcome: z.enum(["deleted", "hidden"]),
  message: z.string()
});
export type RemovalResponse = z.infer<typeof removalResponseSchema>;

export const themeAccentSchema = hexColorSchema
  .refine((accent) => !isDangerHue(accent), "Red is reserved for warnings. Pick another color.")
  .refine(hasThemeAccentContrast, "Accent must meet WCAG AA in light and dark mode");

export const themeUpdateSchema = z.object({
  appName: appNameSchema,
  accent: themeAccentSchema,
  radius: z.enum(["soft", "round"]),
  font: z.enum(["system", "inter"]),
  defaultMode: z.enum(["auto", "light", "dark"]),
  logoDataUrl: imageDataUrlSchema.nullable()
});

export const generalSettingsSchema = z.object({
  appName: z.string(),
  defaultTaxInclusive: z.boolean(),
  invoiceDefaultFormat: z.string(),
  invoiceDefaultPaperFormat: paperFormatSchema
});

export const generalSettingsInputSchema = generalSettingsSchema.extend({
  appName: appNameSchema,
  invoiceDefaultFormat: textSchema.min(1)
});

export const shopSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  legal_name: z.string().nullable(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  state_code: z.string().nullable(),
  pincode: z.string().nullable(),
  phone: z.string().nullable(),
  phone2: z.string().nullable().optional(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  tax_inclusive: z.boolean(),
  upi_vpa: z.string().nullable(),
  upi_payee_name: z.string().nullable(),
  invoice_prefix: z.string(),
  invoice_format: z.string(),
  logo_data_url: z.string().nullable(),
  logo_asset_id: z.string().nullable().optional(),
  invoice_accent: z.string().nullable(),
  invoice_header: z.string().nullable(),
  invoice_footer: z.string().nullable(),
  invoice_terms: z.string().nullable(),
  paper_format: paperFormatSchema,
  active: z.boolean(),
  created_at: z.string(),
  updated_at: z.string()
});

const shopInputFields = {
  name: nameSchema,
  legal_name: optionalField(nameSchema),
  address: optionalField(addressSchema),
  city: optionalField(textSchema),
  state: optionalField(textSchema),
  state_code: optionalField(stateCodeSchema),
  pincode: optionalField(pincodeSchema),
  phone: optionalShopPhoneSchema,
  phone2: optionalShopPhoneSchema,
  email: optionalEmailSchema,
  gstin: optionalField(gstinSchema),
  tax_inclusive: z.boolean().default(true),
  upi_vpa: optionalField(upiVpaSchema),
  upi_payee_name: optionalField(nameSchema),
  invoice_prefix: invoicePrefixSchema,
  invoice_format: textSchema.min(1),
  logo_data_url: shopLogoDataUrlSchema.nullable().optional(),
  invoice_accent: invoiceAccentSchema.nullable().optional(),
  invoice_header: optionalField(textSchema),
  invoice_footer: optionalField(textSchema),
  invoice_terms: optionalField(textSchema),
  paper_format: paperFormatSchema.default("5X7"),
  active: z.boolean().default(true)
};
const shopInputBaseSchema = z.object(shopInputFields);
export const shopInputSchema = shopInputBaseSchema.superRefine((input, ctx) => {
  if (input.phone && input.phone2 && input.phone === input.phone2) {
    ctx.addIssue({ code: "custom", path: ["phone2"], message: "Second phone must differ from Phone" });
  }
});

// Defaults must not materialize omitted PATCH fields.
export const shopPatchSchema = shopInputBaseSchema.partial().extend({
  id: z.string().uuid(),
  tax_inclusive: z.boolean().optional(),
  paper_format: paperFormatSchema.optional(),
  active: z.boolean().optional()
}).strict();

export const adminUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  name: z.string(),
  role: z.enum(["admin", "shopkeeper"]),
  active: z.boolean(),
  created_at: z.string(),
  last_login_at: z.string().nullable(),
  shop_ids: z.array(z.string().uuid())
});

export const userCreateSchema = z.object({
  username: usernameSchema,
  name: nameSchema,
  role: roleSchema,
  password: existingPasswordSchema,
  shop_ids: z.array(z.string().uuid()).max(100).default([])
}).superRefine((input, ctx) => {
  const result = passwordSchemaForRole(input.role).safeParse(input.password);
  if (!result.success) {
    for (const issue of result.error.issues) ctx.addIssue({ code: "custom", path: ["password"], message: issue.message });
  }
});

/** Minimal shop-scoped identities for invoice attribution, not user administration. */
export const billerListQuerySchema = z.object({ shop_id: z.string().uuid() }).strict();
export const billerSchema = z.object({ id: z.string().uuid(), name: z.string(), role: roleSchema });
export const billerListResponseSchema = z.object({ billers: z.array(billerSchema) });
export type Biller = z.infer<typeof billerSchema>;

export const userPatchSchema = z.object({
  id: z.string().uuid(),
  name: nameSchema.optional(),
  role: z.enum(["admin", "shopkeeper"]).optional(),
  active: z.boolean().optional()
});

export const userResetPasswordSchema = createUserResetPasswordSchema("shopkeeper");

export const userShopsSchema = z.object({
  shop_ids: z.array(z.string().uuid()).max(100)
});

export const categorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.enum(["frame", "lens", "contact_lens", "sunglasses", "accessory", "service", "other"]),
  requires_rx: z.boolean(),
  sort_order: z.number().int(),
  active: z.boolean()
});

export const categoryInputSchema = z.object({
  name: catalogNameSchema,
  kind: z.enum(["frame", "lens", "contact_lens", "sunglasses", "accessory", "service", "other"]).optional(),
  requires_rx: z.boolean().optional(),
  sort_order: z.number().int().min(-100000).max(100000).optional(),
  active: z.boolean().optional()
}).strict();

export const categoryPatchSchema = z.object({
  id: z.string().uuid(),
  name: catalogNameSchema.optional(),
  kind: z.enum(["frame", "lens", "contact_lens", "sunglasses", "accessory", "service", "other"]).optional(),
  requires_rx: z.boolean().optional(),
  sort_order: z.number().int().min(-100000).max(100000).optional(),
  active: z.boolean().optional()
}).strict();

export const categoryListQuerySchema = z.object({
  include_inactive: z.enum(["0", "1"]).optional(),
  all: z.enum(["0", "1"]).optional()
}).strict();

export const lensNameSchema = catalogNameSchema;

export const lensNameInputSchema = z.object({
  name: lensNameSchema
}).strict();

export const lensNamePatchSchema = z.object({
  id: z.string().uuid(),
  name: lensNameSchema.optional(),
  sort_order: z.number().int().min(-100000).max(100000).optional(),
  active: z.boolean().optional()
}).strict();

export const lensNameListQuerySchema = z.object({
  include_inactive: z.enum(["0", "1"]).optional(),
  all: z.enum(["0", "1"]).optional()
}).strict();

export const customerSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  phone: z.string(),
  alt_phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  state_code: z.string().nullable(),
  dob: z.string().nullable(),
  notes: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string()
});

export const customerCreateSchema = z.object({
  name: nameSchema,
  phone: phoneSchema,
  alt_phone: optionalPhoneSchema,
  email: optionalEmailSchema,
  address: optionalField(addressSchema),
  state_code: optionalField(stateCodeSchema),
  dob: optionalField(dobSchema),
  notes: optionalField(notesSchema)
});

export const customerPatchSchema = customerCreateSchema.partial();

function rxQuarterSchema(label: string, min: number, max: number) {
  return z.number().finite().min(min, `${label} must be between ${min} and ${max}`)
    .max(max, `${label} must be between ${min} and ${max}`)
    .refine((value) => Number.isInteger(value * 4), `${label} must use 0.25 steps`);
}

export const rxSphSchema = rxQuarterSchema("SPH", -20, 20);
export const rxCylSchema = rxQuarterSchema("CYL", -10, 10);
export const rxAddSchema = rxQuarterSchema("ADD", 0, 4);
export const rxAxisSchema = z.number().int("AXIS must be a whole number from 0 to 180").min(0).max(180);
export const rxPdSchema = z.number().finite().min(20, "PD must be between 20 and 80 mm").max(80, "PD must be between 20 and 80 mm");

export const prescriptionInputSchema = z.object({
  rx_date: nonFutureDateSchema,
  r_sph: rxSphSchema, r_cyl: rxCylSchema, r_axis: rxAxisSchema.nullable().optional(), r_add: rxAddSchema,
  l_sph: rxSphSchema, l_cyl: rxCylSchema, l_axis: rxAxisSchema.nullable().optional(), l_add: rxAddSchema,
  pd_total: rxPdSchema.nullable().optional(), r_pd: rxPdSchema.nullable().optional(), l_pd: rxPdSchema.nullable().optional(),
  r_prism: optionalField(textSchema), r_base: optionalField(textSchema),
  l_prism: optionalField(textSchema), l_base: optionalField(textSchema),
  r_va: optionalField(textSchema), l_va: optionalField(textSchema),
  purpose: optionalField(textSchema), doctor_name: optionalField(nameSchema), notes: optionalField(notesSchema)
}).superRefine((input, ctx) => {
  for (const eye of ["r", "l"] as const) {
    if (input[`${eye}_cyl`] !== 0 && input[`${eye}_axis`] == null) {
      ctx.addIssue({ code: "custom", path: [`${eye}_axis`], message: `${eye.toUpperCase()} AXIS is required when CYL is not zero` });
    }
  }
});
export type PrescriptionInput = z.infer<typeof prescriptionInputSchema>;

// Historical prescriptions can contain out-of-range values, long text, or null core values.
export const prescriptionRecordSchema = z.object({
  rx_date: z.string(),
  r_sph: z.number().nullable(), r_cyl: z.number().nullable(), r_axis: z.number().nullable().optional(), r_add: z.number().nullable(),
  l_sph: z.number().nullable(), l_cyl: z.number().nullable(), l_axis: z.number().nullable().optional(), l_add: z.number().nullable(),
  pd_total: z.number().nullable().optional(), r_pd: z.number().nullable().optional(), l_pd: z.number().nullable().optional(),
  r_prism: z.string().nullable().optional(), r_base: z.string().nullable().optional(),
  l_prism: z.string().nullable().optional(), l_base: z.string().nullable().optional(),
  r_va: z.string().nullable().optional(), l_va: z.string().nullable().optional(),
  purpose: z.string().nullable().optional(), doctor_name: z.string().nullable().optional(), notes: z.string().nullable().optional()
});

export const prescriptionResponseSchema = prescriptionRecordSchema.extend({
  id: z.string().uuid(),
  customer_id: z.string().uuid(),
  created_by: z.string().uuid().nullable(),
  created_at: z.string()
});

export const customerListResponseSchema = z.object({
  customers: z.array(customerSchema),
  next_cursor: z.string().nullable()
});

export const customerDetailSchema = z.object({
  customer: customerSchema,
  sales: z.array(z.object({
    id: z.string().uuid(),
    invoice_no: z.string(),
    shop_id: z.string().uuid(),
    shop_name: z.string(),
    status: z.enum(["active", "cancelled"]),
    total_paise: z.number().int(),
    paid_paise: z.number().int(),
    balance_paise: z.number().int(),
    payment_status: z.enum(["Paid", "Due", "Cancelled"]),
    delivery_date: z.string().nullable(),
    created_at: z.string()
  })),
  prescriptions: z.array(prescriptionResponseSchema),
  dues_paise: z.number().int(),
  next_cursor: z.string().nullable().optional()
});

export const saleDiscountSchema = z.union([
  z.object({ type: z.literal("amount"), amount_paise: moneyPaiseSchema }).strict(),
  z.object({ type: z.literal("percent"), percent_bp: z.number().int().min(0).max(10000) }).strict()
]);

/** Form input { type, value: decimal text, subtotal_paise }; output is an API discount. */
export const discountFormSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("amount"), value: rupeeTextSchema, subtotal_paise: moneyPaiseSchema }),
  z.object({ type: z.literal("percent"), value: discountPercentTextSchema, subtotal_paise: moneyPaiseSchema })
]).superRefine((input, ctx) => {
  if (input.type === "amount" && input.value > input.subtotal_paise) {
    ctx.addIssue({ code: "custom", path: ["value"], message: "Discount cannot exceed the subtotal" });
  }
}).transform((input) => input.type === "amount"
  ? { type: "amount" as const, amount_paise: input.value }
  : { type: "percent" as const, percent_bp: input.value });

export const saleItemInputSchema = z.object({
  category_id: z.string().uuid().nullable().optional(),
  category_name: catalogNameSchema,
  lens_name: z.union([lensNameSchema, z.literal(""), z.null()]).optional(),
  qty: quantitySchema.default(1),
  unit_price_paise: unitPricePaiseSchema,
  gst_rate_bp: gstRateBpSchema.default(0)
}).strict();

export const saleCreateSchema = z.object({
  id: z.string().uuid(),
  shop_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  prescription_id: z.string().uuid().nullable().optional(),
  billed_by_user_id: z.string().uuid().nullable().optional(),
  delivery_date: deliveryDateSchema.nullable().optional(),
  logo_ids: z.array(z.string().uuid()).max(20).superRefine((ids, ctx) => {
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Choose each brand logo only once" });
  }).optional(),
  items: z.array(saleItemInputSchema).min(1).max(MAX_SALE_ITEMS),
  discount: saleDiscountSchema,
  first_payment: z.object({
    id: z.string().uuid(),
    method: z.enum(["cash", "upi"]),
    amount_paise: moneyPaiseSchema,
    upi_ref: optionalField(upiRefSchema)
  }).nullable().optional(),
  notes: optionalField(notesSchema)
}).superRefine((input, ctx) => {
  const subtotal = input.items.reduce((sum, item) => sum + item.qty * item.unit_price_paise, 0);
  if (input.discount.type === "amount" && input.discount.amount_paise > subtotal) {
    ctx.addIssue({ code: "custom", path: ["discount", "amount_paise"], message: "Discount cannot exceed the subtotal" });
  }
});

export const paymentCreateSchema = z.object({
  id: z.string().uuid(),
  method: z.enum(["cash", "upi"]),
  amount_paise: positiveMoneyPaiseSchema,
  upi_ref: optionalField(upiRefSchema),
  note: optionalField(notesSchema)
});

// Refund reasons use the existing ledger note field.
export const refundCreateSchema = paymentCreateSchema.extend({ note: reasonSchema });

export type PaymentInput = z.infer<typeof paymentCreateSchema>;
const queryLimitSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? Number(value) : value),
  z.number().int().min(1).max(100).optional()
);

export const customerListQuerySchema = z.object({
  q: searchTextSchema.optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: queryLimitSchema
}).strict();

export const saleListQuerySchema = z.object({
  shop: z.string().uuid().optional(),
  q: searchTextSchema.optional(),
  match: z.enum(["name_phone_invoice", "name_invoice"]).optional(),
  status: z.enum(["active", "cancelled"]).optional(),
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: queryLimitSchema
}).strict().superRefine(dateRangeOrder);

export const duesQuerySchema = z.object({ shop: z.string().uuid().optional() }).strict();
export const duesResponseSchema = z.object({ dues: z.array(z.object({
  customer_id: z.string().uuid(),
  customer_name: z.string(),
  customer_phone: z.string(),
  due_paise: z.number().int(),
  sale_count: z.number().int()
})) });

export const reportQuerySchema = z.object({
  shop: z.string().uuid().optional(),
  date: dateSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional()
}).strict().superRefine((input, ctx) => {
  dateRangeOrder(input, ctx);
  // Match the report route's date/from/to precedence, including omitted bounds.
  const from = input.date ?? input.from ?? todayDateIST();
  if (input.date || !input.from) dateRangeOrder({ from, to: input.to ?? input.date ?? from }, ctx);
});

export const auditQuerySchema = z.object({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  action: searchTextSchema.optional(),
  user: z.string().uuid().optional(),
  limit: z.preprocess((value) => typeof value === "string" && value.trim() ? Number(value) : value,
    z.number().int().min(1).max(25).optional()),
  offset: z.preprocess((value) => typeof value === "string" && value.trim() ? Number(value) : value,
    z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional())
}).strict().superRefine(dateRangeOrder);

export const cancelSaleSchema = z.object({
  reason: reasonSchema
});

export const saleSummarySchema = z.object({
  id: z.string().uuid(),
  shop_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  invoice_no: z.string(),
  status: z.enum(["active", "cancelled"]),
  delivery_date: z.string().nullable(),
  logo_ids: z.array(z.string().uuid()),
  subtotal_paise: z.number().int(),
  discount_paise: z.number().int(),
  taxable_paise: z.number().int(),
  cgst_paise: z.number().int(),
  sgst_paise: z.number().int(),
  igst_paise: z.number().int(),
  round_off_paise: z.number().int(),
  total_paise: z.number().int(),
  gst_applied: z.boolean(),
  tax_inclusive: z.boolean(),
  paid_paise: z.number().int(),
  balance_paise: z.number().int(),
  payment_status: z.enum(["Paid", "Due", "Cancelled"]),
  created_at: z.string()
});

export const categoryListResponseSchema = z.object({ categories: z.array(categorySchema) });
export const lensNameListResponseSchema = z.object({ lens_names: z.array(z.object({
  id: z.string().uuid(),
  name: z.string(),
  sort_order: z.number().int(),
  active: z.boolean()
})) });

export type AdminUser = z.infer<typeof adminUserSchema>;
export type BrandLogo = z.infer<typeof brandLogoSchema>;
export type BrandLogoInput = z.infer<typeof brandLogoInputSchema>;
export type BrandLogoPatch = z.infer<typeof brandLogoPatchSchema>;
export const auditEntrySchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid().nullable(),
  user_name: z.string().nullable(),
  shop_id: z.string().uuid().nullable(),
  shop_name: z.string().nullable(),
  action: z.string(),
  entity: z.string().nullable(),
  entity_id: z.string().nullable(),
  meta_json: z.string().nullable(),
  at: z.string()
});
export const auditResponseSchema = z.object({ audit: z.array(auditEntrySchema), next_cursor: z.string().nullable().optional() });
export type Category = z.infer<typeof categorySchema>;
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type LensName = z.infer<typeof lensNameListResponseSchema>["lens_names"][number];
export type Customer = z.infer<typeof customerSchema>;
export type CustomerCreate = z.infer<typeof customerCreateSchema>;
export type CustomerDetail = z.infer<typeof customerDetailSchema>;
export type GeneralSettings = z.infer<typeof generalSettingsSchema>;
export type GeneralSettingsInput = z.infer<typeof generalSettingsInputSchema>;
export type DiscountFormInput = z.input<typeof discountFormSchema>;
export type UserResetPasswordInput = z.infer<typeof userResetPasswordSchema>;
export type PrescriptionResponse = z.infer<typeof prescriptionResponseSchema>;
export type SaleCreate = z.infer<typeof saleCreateSchema>;
export type SaleDiscount = z.infer<typeof saleDiscountSchema>;
export type SaleItemInput = z.infer<typeof saleItemInputSchema>;
export type Shop = z.infer<typeof shopSchema>;
export type ShopInput = z.infer<typeof shopInputSchema>;
export type ThemeUpdate = z.infer<typeof themeUpdateSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
