import { z } from "zod";
import { prescriptionInputSchema } from "./rx";
import { hasAccessibleAccent, hasThemeAccentContrast } from "./theme";

export { prescriptionInputSchema } from "./rx";

export const usernameSchema = z.string().trim().min(1).max(64);

export const loginInputSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(256)
});

export const setupInputSchema = z.object({
  username: usernameSchema,
  name: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(256),
  setup_token: z.string().min(1).max(256)
});

export const changePasswordInputSchema = z.object({
  current_password: z.string().min(1).max(256),
  new_password: z.string().min(1).max(256)
});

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

export const themeSchema = z.object({
  appName: z.string().min(1),
  accent: z.string(),
  accentContrast: z.string(),
  radius: z.enum(["soft", "round"]),
  font: z.enum(["system", "inter"]),
  defaultMode: z.enum(["auto", "light", "dark"]),
  logoDataUrl: z.string().nullable()
});

export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>;
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
export type LoginResponse = z.infer<typeof loginResponseSchema>;
export type PublicShop = z.infer<typeof publicShopSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type SetupInput = z.infer<typeof setupInputSchema>;
export type SetupStatus = z.infer<typeof setupStatusSchema>;
export type Theme = z.infer<typeof themeSchema>;

export const defaultTheme: Theme = {
  appName: "Optical POS",
  accent: "#2563eb",
  accentContrast: "#ffffff",
  radius: "soft",
  font: "system",
  defaultMode: "auto",
  logoDataUrl: null
};

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/iu, "Use a six-digit hex colour");
const accessibleInvoiceAccentSchema = hexColorSchema.refine(hasAccessibleAccent, {
  message: "Choose an invoice accent with readable contrast"
});

export const imageDataUrlSchema = z
  .string()
  .max(150 * 1024, "Logo must be 150 KB or smaller")
  .regex(/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+=*$/iu, "Use a PNG, JPEG, or WebP data URL");

export const themeUpdateSchema = z.object({
  appName: z.string().trim().min(1).max(120),
  accent: hexColorSchema.refine(hasThemeAccentContrast, "Accent must meet WCAG AA in light and dark mode"),
  radius: z.enum(["soft", "round"]),
  font: z.enum(["system", "inter"]),
  defaultMode: z.enum(["auto", "light", "dark"]),
  logoDataUrl: imageDataUrlSchema.nullable()
});

export const generalSettingsSchema = z.object({
  appName: z.string().trim().min(1).max(120),
  defaultTaxInclusive: z.boolean(),
  invoiceDefaultFormat: z.string().trim().min(1).max(120),
  invoiceDefaultPaperSize: z.enum(["A4", "THERMAL80"])
});

export const catalogOptionsSchema = z.object({
  lensTypes: z.array(z.string().trim().min(1).max(80)).max(100),
  indexes: z.array(z.string().trim().min(1).max(40)).max(100),
  coatings: z.array(z.string().trim().min(1).max(80)).max(100)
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
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  tax_inclusive: z.boolean(),
  upi_vpa: z.string().nullable(),
  upi_payee_name: z.string().nullable(),
  invoice_prefix: z.string(),
  invoice_format: z.string(),
  logo_data_url: z.string().nullable(),
  invoice_accent: z.string().nullable(),
  invoice_header: z.string().nullable(),
  invoice_footer: z.string().nullable(),
  invoice_terms: z.string().nullable(),
  paper_size: z.enum(["A4", "THERMAL80"]),
  active: z.boolean(),
  created_at: z.string(),
  updated_at: z.string()
});

export const shopInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  legal_name: nullableText(160),
  address: nullableText(500),
  city: nullableText(100),
  state: nullableText(100),
  state_code: nullableText(10),
  pincode: nullableText(20),
  phone: nullableText(40),
  email: z.string().trim().email().max(160).nullable().optional(),
  gstin: nullableText(32),
  tax_inclusive: z.boolean().default(true),
  upi_vpa: nullableText(160),
  upi_payee_name: nullableText(160),
  invoice_prefix: z.string().trim().min(1).max(32),
  invoice_format: z.string().trim().min(1).max(120),
  logo_data_url: imageDataUrlSchema.nullable().optional(),
  invoice_accent: accessibleInvoiceAccentSchema.nullable().optional(),
  invoice_header: nullableText(1000),
  invoice_footer: nullableText(1000),
  invoice_terms: nullableText(2000),
  paper_size: z.enum(["A4", "THERMAL80"]).default("A4"),
  active: z.boolean().default(true)
});

export const shopPatchSchema = shopInputSchema.partial().extend({
  id: z.string().uuid()
});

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
  name: z.string().trim().min(1).max(120),
  role: z.enum(["admin", "shopkeeper"]),
  password: z.string().min(1).max(256),
  shop_ids: z.array(z.string().uuid()).max(100).default([])
});

export const userPatchSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  role: z.enum(["admin", "shopkeeper"]).optional(),
  active: z.boolean().optional()
});

export const userResetPasswordSchema = z.object({
  password: z.string().min(1).max(256)
});

export const userShopsSchema = z.object({
  shop_ids: z.array(z.string().uuid()).max(100)
});

export const categorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: z.enum(["frame", "lens", "contact_lens", "sunglasses", "accessory", "service", "other"]),
  requires_rx: z.boolean(),
  hsn: z.string().nullable(),
  gst_rate_bp: z.number().int().min(0).max(10000),
  sort_order: z.number().int(),
  active: z.boolean()
});

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(["frame", "lens", "contact_lens", "sunglasses", "accessory", "service", "other"]).default("other"),
  requires_rx: z.boolean().default(false),
  hsn: nullableText(32),
  gst_rate_bp: z.number().int().min(0).max(10000).default(0),
  sort_order: z.number().int().min(-100000).max(100000).default(0),
  active: z.boolean().default(true)
});

export const categoryPatchSchema = categoryInputSchema.partial().extend({
  id: z.string().uuid()
});

export const productSchema = z.object({
  id: z.string().uuid(),
  category_id: z.string().uuid(),
  name: z.string(),
  brand: z.string().nullable(),
  default_price_paise: z.number().int().min(0),
  hsn: z.string().nullable(),
  gst_rate_bp: z.number().int().min(0).max(10000).nullable(),
  details_json: z.string().nullable(),
  active: z.boolean(),
  created_at: z.string()
});

export const productInputSchema = z.object({
  category_id: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  brand: nullableText(120),
  default_price_paise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  hsn: nullableText(32),
  gst_rate_bp: z.number().int().min(0).max(10000).nullable().optional(),
  details_json: z.string().max(20000).nullable().optional(),
  active: z.boolean().default(true)
});

export const productPatchSchema = productInputSchema.partial().extend({
  id: z.string().uuid()
});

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
  name: z.string().trim().min(1).max(160),
  phone: z.string().trim().min(1).max(40),
  alt_phone: nullableText(40),
  email: z.string().trim().email().max(160).nullable().optional(),
  address: nullableText(500),
  state_code: nullableText(10),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullable().optional(),
  notes: nullableText(2000)
});

export const customerPatchSchema = customerCreateSchema.partial();

export const prescriptionResponseSchema = prescriptionInputSchema.extend({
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
    created_at: z.string()
  })),
  prescriptions: z.array(prescriptionResponseSchema),
  dues_paise: z.number().int()
});

export const saleDiscountSchema = z.union([
  z.object({ type: z.literal("amount"), amount_paise: z.number().int().min(0) }),
  z.object({ type: z.literal("percent"), percent_bp: z.number().int().min(0).max(10000) })
]);

export const saleItemInputSchema = z.object({
  product_id: z.string().uuid(),
  qty: z.number().int().min(1).max(10000),
  details: z.record(z.string(), z.string()).optional().default({})
});

export const saleCreateSchema = z.object({
  id: z.string().uuid(),
  shop_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  prescription_id: z.string().uuid().nullable().optional(),
  items: z.array(saleItemInputSchema).min(1).max(100),
  discount: saleDiscountSchema,
  first_payment: z.object({
    id: z.string().uuid(),
    method: z.enum(["cash", "upi"]),
    amount_paise: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    upi_ref: z.string().trim().max(80).nullable().optional()
  }).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional()
});

export const paymentCreateSchema = z.object({
  id: z.string().uuid(),
  method: z.enum(["cash", "upi"]),
  amount_paise: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  upi_ref: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional()
});

export const refundCreateSchema = paymentCreateSchema;

export type PaymentInput = z.infer<typeof paymentCreateSchema>;
const queryLimitSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? Number(value) : value),
  z.number().int().min(1).max(100).optional()
);

const queryTextSchema = (max: number) => z.string().trim().max(max).optional();

export const catalogQuerySchema = z.object({
  include_inactive: z.enum(["0", "1"]).optional()
}).strict();

export const customerListQuerySchema = z.object({
  q: queryTextSchema(160),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: queryLimitSchema
}).strict();

export const saleListQuerySchema = z.object({
  shop: z.string().uuid().optional(),
  q: queryTextSchema(160),
  status: z.enum(["active", "cancelled"]).optional(),
  from: queryTextSchema(64),
  to: queryTextSchema(64),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: queryLimitSchema
}).strict();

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
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional()
}).strict();

export const cancelSaleSchema = z.object({
  reason: z.string().trim().min(1).max(500)
});

export const saleSummarySchema = z.object({
  id: z.string().uuid(),
  shop_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  invoice_no: z.string(),
  status: z.enum(["active", "cancelled"]),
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

export const catalogResponseSchema = z.object({
  categories: z.array(categorySchema),
  products: z.array(productSchema),
  catalog_options: catalogOptionsSchema
});

export type AdminUser = z.infer<typeof adminUserSchema>;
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
export const auditResponseSchema = z.object({ audit: z.array(auditEntrySchema) });
export type CatalogOptions = z.infer<typeof catalogOptionsSchema>;
export type CatalogResponse = z.infer<typeof catalogResponseSchema>;
export type Category = z.infer<typeof categorySchema>;
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type Customer = z.infer<typeof customerSchema>;
export type CustomerCreate = z.infer<typeof customerCreateSchema>;
export type CustomerDetail = z.infer<typeof customerDetailSchema>;
export type GeneralSettings = z.infer<typeof generalSettingsSchema>;
export type PrescriptionResponse = z.infer<typeof prescriptionResponseSchema>;
export type SaleCreate = z.infer<typeof saleCreateSchema>;
export type SaleDiscount = z.infer<typeof saleDiscountSchema>;
export type SaleItemInput = z.infer<typeof saleItemInputSchema>;
export type Product = z.infer<typeof productSchema>;
export type ProductInput = z.infer<typeof productInputSchema>;
export type Shop = z.infer<typeof shopSchema>;
export type ShopInput = z.infer<typeof shopInputSchema>;
export type ThemeUpdate = z.infer<typeof themeUpdateSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
