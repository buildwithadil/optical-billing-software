import type { PaperFormat } from "../../../shared/paper-format";
import { BRAND_LOGO_CACHE_PREFIX } from "./brand-logos";
import { BILLER_CACHE_PREFIX } from "./billers";

export interface ShopSnapshot {
  id: string;
  name: string;
  legal_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pincode: string | null;
  phone: string | null;
  phone2?: string | null;
  email: string | null;
  gstin: string | null;
  tax_inclusive: boolean;
  upi_vpa: string | null;
  upi_payee_name: string | null;
  invoice_prefix: string;
  invoice_format: string;
  logo_data_url?: string | null;
  logo_asset_id?: string | null;
  invoice_accent: string | null;
  invoice_header: string | null;
  invoice_footer: string | null;
  invoice_terms: string | null;
  paper_format: PaperFormat;
  /** Present only on legacy cached snapshots; the API normalizes it to paper_format. */
  paper_size?: "A4" | "THERMAL80";
  billed_by: string | null;
}

export interface CustomerSnapshot {
  id: string;
  name: string;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  address: string | null;
  state_code: string | null;
  dob: string | null;
  notes: string | null;
}

export interface SaleItemSnapshot {
  id: string;
  sale_id: string;
  sort_order: number;
  category_id: string | null;
  product_id: string | null;
  category_name: string;
  name: string;
  details_json: string | null;
  /** Kept for old cached/API sale payloads that exposed lens_name directly. */
  lens_name?: string | null;
  qty: number;
  unit_price_paise: number;
  gross_paise: number;
  discount_paise: number;
  gst_rate_bp: number;
  taxable_paise: number;
  tax_paise: number;
  line_total_paise: number;
}

export function lensNameForItem(item: Pick<SaleItemSnapshot, "details_json" | "lens_name">): string | null {
  if (typeof item.lens_name === "string" && item.lens_name.trim()) return item.lens_name.trim();
  if (!item.details_json) return null;
  try {
    const parsed: unknown = JSON.parse(item.details_json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const value = (parsed as { lens_name?: unknown }).lens_name;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export interface SalePaymentSnapshot {
  id: string;
  sale_id: string;
  kind: "full" | "advance" | "balance" | "refund";
  method: "cash" | "upi";
  amount_paise: number;
  upi_ref: string | null;
  note: string | null;
  received_by: string;
  received_at: string;
}

export interface PrescriptionSnapshot {
  id: string;
  customer_id: string;
  rx_date: string;
  r_sph: number;
  r_cyl: number;
  r_axis: number | null;
  r_add: number;
  l_sph: number;
  l_cyl: number;
  l_axis: number | null;
  l_add: number;
  pd_total: number | null;
  r_pd: number | null;
  l_pd: number | null;
  r_prism: string | null;
  r_base: string | null;
  l_prism: string | null;
  l_base: string | null;
  r_va: string | null;
  l_va: string | null;
  purpose: string | null;
  doctor_name: string | null;
  notes: string | null;
}

export interface SaleResponse {
  id: string;
  shop_id: string;
  customer_id: string;
  prescription_id: string | null;
  /** Optional for sale payloads cached before invoice-v2. */
  delivery_date?: string | null;
  logo_ids?: string[];
  /** API-resolved immutable shop asset; serialized with the complete cached sale. */
  shop_logo_data_url?: string | null;
  fy: string;
  seq: number;
  invoice_no: string;
  status: "active" | "cancelled";
  subtotal_paise: number;
  discount_paise: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  round_off_paise: number;
  total_paise: number;
  gst_applied: boolean;
  tax_inclusive: boolean;
  shop_snapshot: ShopSnapshot;
  customer_snapshot: CustomerSnapshot;
  notes: string | null;
  created_by: string;
  created_at: string;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  paid_paise: number;
  balance_paise: number;
  payment_status: "Paid" | "Due" | "Cancelled";
  items: SaleItemSnapshot[];
  payments: SalePaymentSnapshot[];
  prescription: PrescriptionSnapshot | null;
}

const SALE_CACHE_PREFIX = "optical-pos-sale-v2:";
const DRAFT_CACHE_PREFIX = "optical-pos-sale-draft-v2:";
const PAYMENT_CACHE_PREFIX = "optical-pos-payment-v2:";
const LEGACY_PRIVATE_CACHE_PREFIXES = [
  "optical-pos-sale:",
  "optical-pos-sale-draft",
  "optical-pos-sale-payment:",
  "optical-pos-balance-payment:"
];

const encoded = (value: string): string => encodeURIComponent(value);

export const saleCacheKey = (userId: string, shopId: string, id: string): string =>
  `${SALE_CACHE_PREFIX}${encoded(userId)}:${encoded(shopId)}:${encoded(id)}`;

export const saleDraftCacheKey = (userId: string, shopId: string): string =>
  `${DRAFT_CACHE_PREFIX}${encoded(userId)}:${encoded(shopId)}`;

export const paymentCacheKey = (kind: "sale" | "balance", userId: string, shopId: string, saleId: string): string =>
  `${PAYMENT_CACHE_PREFIX}${kind}:${encoded(userId)}:${encoded(shopId)}:${encoded(saleId)}`;

export const gstRateCacheKey = (userId: string, shopId: string): string =>
  `optical-pos-gst-rate-v2:${encoded(userId)}:${encoded(shopId)}`;

export function cacheSale(userId: string, sale: SaleResponse): void {
  try { window.localStorage.setItem(saleCacheKey(userId, sale.shop_id, sale.id), JSON.stringify(sale)); } catch { /* Offline cache is best effort. */ }
}

function isCachedSale(value: unknown, id: string): value is SaleResponse {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<SaleResponse>;
  return typeof candidate.id === "string" && candidate.id === id && typeof candidate.shop_id === "string" && typeof candidate.invoice_no === "string";
}

export function readCachedSale(userId: string, id: string): SaleResponse | null {
  try {
    const prefix = `${SALE_CACHE_PREFIX}${encoded(userId)}:`;
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
      if (isCachedSale(parsed, id)) return parsed;
    }
  } catch { /* Offline cache is best effort. */ }
  return null;
}

export function deleteCachedSale(userId: string, id: string): void {
  try {
    const prefix = `${SALE_CACHE_PREFIX}${encoded(userId)}:`;
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
      if (isCachedSale(parsed, id)) window.localStorage.removeItem(key);
    }
  } catch { /* Cache cleanup is best effort. */ }
}

export function clearPrivateCaches(): void {
  try {
    const prefixes = [SALE_CACHE_PREFIX, DRAFT_CACHE_PREFIX, PAYMENT_CACHE_PREFIX, "optical-pos-gst-rate-v2:", "optical-pos-active-shop:", BRAND_LOGO_CACHE_PREFIX, BILLER_CACHE_PREFIX, ...LEGACY_PRIVATE_CACHE_PREFIXES];
    for (const key of Object.keys(window.localStorage)) {
      if (prefixes.some((prefix) => key.startsWith(prefix))) window.localStorage.removeItem(key);
    }
  } catch { /* Cache cleanup is best effort. */ }
}
