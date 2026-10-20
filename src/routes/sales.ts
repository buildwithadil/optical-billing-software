import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { formatInvoiceNumber, financialYear } from "../../shared/invoice";
import { calculateSaleTotals, type SaleLineInput } from "../../shared/totals";
import { paymentSummary } from "../../shared/payments";
import { paperFormatFromSnapshot } from "../../shared/paper-format";
import { cancelSaleSchema, paymentCreateSchema, refundCreateSchema, saleCreateSchema, saleListQuerySchema } from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { getAuthenticatedUser } from "../lib/session";
import { parseJson, parseQuery } from "../lib/http";
import { customerTokenIdsQuery } from "../lib/customer-search";
import type { Env } from "../types";
import { salesSearchMode } from "./sales-search";
import { resolveShopLogo } from "../lib/shop-logo-assets";
import { brandLogoStorage } from "../lib/brand-logo-storage";

interface ShopSaleRow {
  id: string;
  name: string;
  legal_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pincode: string | null;
  phone: string | null;
  phone2: string | null;
  email: string | null;
  gstin: string | null;
  tax_inclusive: number;
  upi_vpa: string | null;
  upi_payee_name: string | null;
  invoice_prefix: string;
  invoice_format: string;
  logo_data_url: string | null;
  logo_asset_id?: string | null;
  invoice_accent: string | null;
  invoice_header: string | null;
  invoice_footer: string | null;
  invoice_terms: string | null;
  paper_format: "5X7" | "A4" | "THERMAL80";
  active: number;
}

interface CustomerSaleRow {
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

interface SaleRow {
  id: string;
  shop_id: string;
  customer_id: string;
  prescription_id: string | null;
  delivery_date: string | null;
  logo_ids: string | null;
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
  paid_paise: number;
  gst_applied: number;
  tax_inclusive: number;
  shop_snapshot: string;
  customer_snapshot: string;
  notes: string | null;
  created_by: string;
  created_at: string;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

interface SaleItemRow {
  id: string;
  sale_id: string;
  sort_order: number;
  category_id: string | null;
  product_id: string | null;
  category_name: string;
  name: string;
  details_json: string | null;
  qty: number;
  unit_price_paise: number;
  gross_paise: number;
  discount_paise: number;
  gst_rate_bp: number;
  taxable_paise: number;
  tax_paise: number;
  line_total_paise: number;
}

function legacyLensName(detailsJson: string | null): string | null {
  if (!detailsJson) return null;
  try {
    const parsed: unknown = JSON.parse(detailsJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const value = (parsed as { lens_name?: unknown }).lens_name;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

function responseSaleItem(row: SaleItemRow & { lens_name?: string | null }) {
  const scalar = typeof row.lens_name === "string" && row.lens_name.trim() ? row.lens_name.trim() : null;
  return { ...row, lens_name: scalar ?? legacyLensName(row.details_json) };
}

interface PaymentRow {
  id: string;
  sale_id: string;
  kind: string;
  method: string;
  amount_paise: number;
  upi_ref: string | null;
  note: string | null;
  received_by: string;
  received_at: string;
}

interface PrescriptionSaleRow {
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

interface SaleListRow extends SaleRow {
  shop_name: string;
  customer_name: string;
  customer_phone: string;
  paid_paise: number;
}

interface SaleListBaseRow extends SaleRow {
  shop_name: string;
  customer_name: string;
  customer_phone: string;
}

function encodeCursor(createdAt: string, id: string): string {
  return btoa(JSON.stringify({ created_at: createdAt, id })).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeCursor(value: string): { created_at: string; id: string } {
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(value.length + ((4 - (value.length % 4)) % 4), "=");
    const parsed: unknown = JSON.parse(atob(padded));
    if (typeof parsed !== "object" || parsed === null || typeof (parsed as { created_at?: unknown }).created_at !== "string" || typeof (parsed as { id?: unknown }).id !== "string") throw new Error("Invalid cursor");
    return parsed as { created_at: string; id: string };
  } catch {
    throw new BlazeError(400, "Invalid cursor", { code: "INVALID_CURSOR" });
  }
}

function escapeLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

async function matchingCustomerIds(env: Env, query: string, includePhone: boolean): Promise<string[]> {
  const queryPlan = customerTokenIdsQuery(query, includePhone);
  if (!queryPlan.valid) return [];
  const rows = await env.DB.prepare(`${queryPlan.sql} LIMIT 5000`).bind(...queryPlan.bindings).all<{ id: string }>();
  return rows.results.map((row) => row.id);
}

interface DateBoundary {
  value: string;
  operator: ">=" | "<=" | "<";
}

function parseDateBoundary(value: string, end: boolean): DateBoundary {
  // Calendar/timestamp validity and range ordering are enforced by saleListQuerySchema.
  if (value.length === 10) {
    const start = new Date(`${value}T00:00:00+05:30`);
    if (end) {
      return { value: new Date(start.getTime() + 24 * 60 * 60 * 1000).toISOString(), operator: "<" };
    }
    return { value: start.toISOString(), operator: ">=" };
  }

  const parsed = new Date(value);
  return { value: parsed.toISOString(), operator: end ? "<=" : ">=" };
}

function parseJsonObject(value: string | null): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseLogoIds(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((item): item is string => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

export function snapshotShop(shop: ShopSaleRow, billedBy: string) {
  return {
    id: shop.id,
    name: shop.name,
    legal_name: shop.legal_name,
    address: shop.address,
    city: shop.city,
    state: shop.state,
    state_code: shop.state_code,
    pincode: shop.pincode,
    phone: shop.phone,
    phone2: shop.phone2,
    email: shop.email,
    gstin: shop.gstin,
    tax_inclusive: shop.tax_inclusive === 1,
    upi_vpa: shop.upi_vpa,
    upi_payee_name: shop.upi_payee_name,
    invoice_prefix: shop.invoice_prefix,
    invoice_format: shop.invoice_format,
    logo_asset_id: shop.logo_asset_id ?? null,
    invoice_accent: shop.invoice_accent,
    invoice_header: shop.invoice_header,
    invoice_footer: shop.invoice_footer,
    invoice_terms: shop.invoice_terms,
    paper_format: shop.paper_format,
    billed_by: billedBy
  };
}

function snapshotCustomer(customer: CustomerSaleRow) {
  return { ...customer };
}

export function responseSale(row: SaleRow, paidPaise: number) {
  const shopSnapshot = parseJsonObject(row.shop_snapshot);
  if (!Object.hasOwn(shopSnapshot, "phone2")) shopSnapshot.phone2 = null;
  shopSnapshot.paper_format = paperFormatFromSnapshot(shopSnapshot);
  // A missing historical snapshot cannot be reconstructed from today's user name.
  if (typeof shopSnapshot.billed_by !== "string" || !shopSnapshot.billed_by.trim()) shopSnapshot.billed_by = null;
  return {
    ...row,
    logo_ids: parseLogoIds(row.logo_ids),
    delivery_date: row.delivery_date,
    gst_applied: row.gst_applied === 1,
    tax_inclusive: row.tax_inclusive === 1,
    ...paymentSummary(row.total_paise, paidPaise, row.status),
    shop_snapshot: shopSnapshot,
    customer_snapshot: parseJsonObject(row.customer_snapshot)
  };
}

function responseSaleList(row: SaleListRow) {
  return {
    id: row.id,
    shop_id: row.shop_id,
    customer_id: row.customer_id,
    invoice_no: row.invoice_no,
    status: row.status,
    delivery_date: row.delivery_date,
    logo_ids: parseLogoIds(row.logo_ids),
    subtotal_paise: row.subtotal_paise,
    discount_paise: row.discount_paise,
    taxable_paise: row.taxable_paise,
    cgst_paise: row.cgst_paise,
    sgst_paise: row.sgst_paise,
    igst_paise: row.igst_paise,
    round_off_paise: row.round_off_paise,
    total_paise: row.total_paise,
    gst_applied: row.gst_applied === 1,
    tax_inclusive: row.tax_inclusive === 1,
    ...paymentSummary(row.total_paise, row.paid_paise, row.status),
    created_at: row.created_at,
    shop_name: row.shop_name,
    customer_name: row.customer_name,
    customer_phone: row.customer_phone
  };
}

async function loadSale(env: Env, id: string): Promise<SaleRow | null> {
  return env.DB.prepare(
    `SELECT s.id, s.shop_id, s.customer_id, s.prescription_id, s.delivery_date, s.logo_ids, s.fy, s.seq, s.invoice_no, s.status,
            s.subtotal_paise, s.discount_paise, s.taxable_paise, s.cgst_paise, s.sgst_paise,
            s.igst_paise, s.round_off_paise, s.total_paise, s.gst_applied, s.tax_inclusive,
            s.paid_paise,
            s.shop_snapshot, s.customer_snapshot, s.notes, s.created_by, s.created_at,
            s.cancelled_by, s.cancelled_at, s.cancel_reason
     FROM sales AS s WHERE s.id = ?`
  ).bind(id).first<SaleRow>();
}

async function paidForSale(env: Env, id: string): Promise<number> {
  const row = await env.DB
    .prepare("SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount_paise ELSE amount_paise END), 0) AS paid_paise FROM payments WHERE sale_id = ?")
    .bind(id)
    .first<{ paid_paise: number }>();
  return row?.paid_paise ?? 0;
}

async function paymentForSale(env: Env, paymentId: string): Promise<PaymentRow | null> {
  return env.DB.prepare(
    `SELECT id, sale_id, kind, method, amount_paise, upi_ref, note, received_by, received_at
     FROM payments WHERE id = ?`
  ).bind(paymentId).first<PaymentRow>();
}

function conditionalAuditStatement(
  env: Env,
  input: Parameters<typeof auditStatement>[1]
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO audit_log (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`
  ).bind(
    crypto.randomUUID(),
    input.userId,
    input.shopId ?? null,
    input.action,
    input.entity,
    input.entityId,
    JSON.stringify(input.metadata ?? {}),
    input.at ?? new Date().toISOString()
  );
}

async function assertShopAccess(env: Env, userId: string, role: string, shopId: string): Promise<void> {
  if (role === "admin") return;
  const row = await env.DB.prepare("SELECT 1 AS assigned FROM user_shops WHERE user_id = ? AND shop_id = ? LIMIT 1").bind(userId, shopId).first<{ assigned: number }>();
  if (!row) throw new BlazeError(403, "Forbidden", { code: "SHOP_ACCESS_DENIED" });
}

async function billedByName(
  env: Env,
  actor: { id: string; role: string },
  shopId: string,
  selectedUserId: string | null | undefined
): Promise<{ id: string; name: string }> {
  const userId = selectedUserId ?? actor.id;
  const row = await env.DB.prepare(
    `SELECT u.id, u.name
     FROM users AS u
     WHERE u.id = ? AND u.active = 1
       AND (u.role = 'admin' OR EXISTS (
         SELECT 1 FROM user_shops AS assigned
         WHERE assigned.user_id = u.id AND assigned.shop_id = ?
       ))`
  ).bind(userId, shopId).first<{ id: string; name: string }>();
  if (!row) {
    throw new BlazeError(422, "Select an active billed-by user for this shop", { code: "BILLED_BY_NOT_AVAILABLE" });
  }
  return row;
}

async function loadSaleDetail(env: Env, sale: SaleRow) {
  // Read the status, complete ledger sum, and bounded timeline in one snapshot.
  const [summary, items, payments, prescription] = await env.DB.batch([
    env.DB.prepare(`SELECT s.id, s.shop_id, s.customer_id, s.prescription_id, s.delivery_date, s.logo_ids, s.fy, s.seq, s.invoice_no, s.status,
                 s.subtotal_paise, s.discount_paise, s.taxable_paise, s.cgst_paise, s.sgst_paise,
                 s.igst_paise, s.round_off_paise, s.total_paise, s.gst_applied, s.tax_inclusive,
       s.shop_snapshot, s.customer_snapshot, s.notes, s.created_by, s.created_at,
      s.cancelled_by, s.cancelled_at, s.cancel_reason,
      COALESCE((SELECT SUM(CASE WHEN kind = 'refund' THEN -amount_paise ELSE amount_paise END)
        FROM payments WHERE sale_id = s.id), 0) AS paid_paise
      FROM sales AS s WHERE s.id = ?`).bind(sale.id),
    env.DB
      .prepare(
         `SELECT id, sale_id, sort_order, category_id, product_id, category_name, name, details_json,
                 qty, unit_price_paise, gross_paise, discount_paise, gst_rate_bp,
                 taxable_paise, tax_paise, line_total_paise
         FROM sale_items WHERE sale_id = ? ORDER BY sort_order, id LIMIT 100`
      )
       .bind(sale.id),
    env.DB
      .prepare(
         `SELECT p.id, p.sale_id, p.kind, p.method, p.amount_paise, p.upi_ref, p.note,
                 COALESCE(receiver.name, p.received_by) AS received_by, p.received_at
          FROM payments AS p LEFT JOIN users AS receiver ON receiver.id = p.received_by
          WHERE p.sale_id = ? ORDER BY p.received_at DESC, p.id DESC LIMIT 100`
      )
       .bind(sale.id),
     env.DB.prepare(
       `SELECT id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add,
               pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va,
               purpose, doctor_name, notes
        FROM prescriptions WHERE id = ? AND customer_id = ?`
     ).bind(sale.prescription_id, sale.customer_id)
  ]);
  const current = summary.results[0] as unknown as SaleRow & { paid_paise: number };
  const shopLogoDataUrl = await resolveShopLogo(env, parseJsonObject(current.shop_snapshot));
  return {
     ...responseSale(current, current.paid_paise),
     shop_logo_data_url: shopLogoDataUrl,
     items: items.results.map((row) => responseSaleItem(row as unknown as SaleItemRow)),
    payments: payments.results,
    prescription: (prescription.results[0] as PrescriptionSaleRow | undefined) ?? null
  };
}

async function assertActiveCategories(env: Env, categoryIds: string[]): Promise<Map<string, string>> {
  if (categoryIds.length === 0) return new Map();
  const rows = await env.DB
    .prepare("SELECT id, name FROM categories WHERE active = 1 AND id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(categoryIds))
    .all<{ id: string; name: string }>();
  if (rows.results.length !== new Set(categoryIds).size) {
    throw new BlazeError(422, "One or more categories are unavailable", { code: "CATEGORY_NOT_FOUND" });
  }
  return new Map(rows.results.map((row) => [row.id, row.name]));
}

async function assertBrandLogos(env: Env, logoIds: string[]): Promise<void> {
  if (logoIds.length === 0) return;
  const rows = await env.DB.prepare(
    "SELECT id FROM brand_logos WHERE id IN (SELECT value FROM json_each(?)) LIMIT 20"
  ).bind(JSON.stringify(logoIds)).all<{ id: string }>();
  if (rows.results.length !== logoIds.length) {
    throw new BlazeError(422, "One or more brand logos are unavailable", { code: "BRAND_LOGO_NOT_FOUND" });
  }
}

export async function activeBrandLogoIds(env: Env): Promise<string[]> {
  const storage = await brandLogoStorage(env);
  const rows = await env.DB.prepare(
    storage.kind === "legacy"
      ? `SELECT id FROM brand_logos WHERE hidden = 0 ORDER BY created_at, name COLLATE NOCASE, id LIMIT 20`
      : `SELECT id FROM brand_logos WHERE active = 1 ORDER BY sort_order, name COLLATE NOCASE, id LIMIT 20`
  ).all<{ id: string }>();
  return rows.results.map((row) => row.id);
}

const createSale: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, saleCreateSchema);
  const existing = await loadSale(req.env, input.id);
  if (existing) {
    await assertShopAccess(req.env, actor.id, actor.role, existing.shop_id);
    res.json(await loadSaleDetail(req.env, existing));
    return;
  }

  const shop = await req.env.DB.prepare(
    `SELECT id, name, legal_name, address, city, state, state_code, pincode, phone, phone2, email,
            gstin, tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix, invoice_format,
            logo_data_url, logo_asset_id, invoice_accent, invoice_header, invoice_footer, invoice_terms,
            paper_format, active
     FROM shops WHERE id = ? AND active = 1`
  ).bind(input.shop_id).first<ShopSaleRow>();
  if (!shop) throw new BlazeError(404, "Shop not found", { code: "SHOP_NOT_FOUND" });
  await assertShopAccess(req.env, actor.id, actor.role, shop.id);
  const billedBy = await billedByName(req.env, actor, shop.id, input.billed_by_user_id);
  const customer = await req.env.DB.prepare("SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes FROM customers WHERE id = ?").bind(input.customer_id).first<CustomerSaleRow>();
  if (!customer) throw new BlazeError(404, "Customer not found", { code: "CUSTOMER_NOT_FOUND" });

  const logoIds = input.logo_ids ?? await activeBrandLogoIds(req.env);
  await assertBrandLogos(req.env, logoIds);
  const categoryNames = await assertActiveCategories(req.env, input.items.flatMap((item) => item.category_id ? [item.category_id] : []));
  const gstApplied = Boolean(shop.gstin?.trim());
  if (input.first_payment?.amount_paise && input.first_payment.method === "upi" && !shop.upi_vpa?.trim()) {
    throw new BlazeError(422, "This shop has no UPI ID configured", { code: "UPI_NOT_CONFIGURED" });
  }
  const productLines = input.items.map((item) => ({
    request: item,
    line: {
      id: item.category_id ?? undefined,
      category_id: item.category_id ?? null,
      product_id: null,
      category_name: item.category_id ? categoryNames.get(item.category_id) ?? item.category_name : item.category_name,
      details_json: item.lens_name?.trim() ? JSON.stringify({ lens_name: item.lens_name.trim() }) : null,
      qty: item.qty,
      unit_price_paise: item.unit_price_paise,
      gst_rate_bp: gstApplied ? item.gst_rate_bp : 0
    } satisfies SaleLineInput
  }));

  if (input.prescription_id) {
    const prescription = await req.env.DB.prepare("SELECT id FROM prescriptions WHERE id = ? AND customer_id = ?").bind(input.prescription_id, customer.id).first<{ id: string }>();
    if (!prescription) throw new BlazeError(422, "Prescription does not belong to this customer", { code: "INVALID_PRESCRIPTION" });
  }

  const taxSplit = shop.state_code && customer.state_code && shop.state_code !== customer.state_code ? "igst" : "cgst_sgst";
  let totals: ReturnType<typeof calculateSaleTotals>;
  try {
    totals = calculateSaleTotals({
      lines: productLines.map((item) => item.line),
      discount: input.discount,
      gst_applied: gstApplied,
      tax_inclusive: shop.tax_inclusive === 1,
      tax_split: taxSplit
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sale totals are outside the supported bounds";
    throw new BlazeError(422, message, { code: "SALE_TOTALS_INVALID" });
  }
  const fy = financialYear(new Date());
  const createdAt = new Date().toISOString();
  const shopSnapshot = JSON.stringify(snapshotShop(shop, billedBy.name));
  const customerSnapshot = JSON.stringify(snapshotCustomer(customer));
  // A zero advance is an unpaid sale, not a zero-valued ledger row.
  const firstPayment = input.first_payment?.amount_paise ? input.first_payment : null;
  if (firstPayment && firstPayment.amount_paise > totals.total_paise) {
    throw new BlazeError(422, "Payment cannot exceed the sale total", { code: "OVERPAYMENT" });
  }
  const statements: D1PreparedStatement[] = [
    req.env.DB.prepare("INSERT INTO invoice_counters (shop_id, fy, last_seq) VALUES (?, ?, 0) ON CONFLICT(shop_id, fy) DO NOTHING").bind(shop.id, fy),
    req.env.DB.prepare("UPDATE invoice_counters SET last_seq = last_seq + 1 WHERE shop_id = ? AND fy = ?").bind(shop.id, fy),
    req.env.DB
      .prepare(
        `INSERT INTO sales
         (id, shop_id, customer_id, prescription_id, delivery_date, logo_ids, fy, seq, invoice_no, status,
           subtotal_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise,
           round_off_paise, total_paise, gst_applied, tax_inclusive, paid_paise, shop_snapshot,
           customer_snapshot, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?,
           ?, ?,
           (SELECT last_seq FROM invoice_counters WHERE shop_id = ? AND fy = ?),
           replace(replace(replace(?, '{PREFIX}', ?), '{FY}', ?), '{SEQ4}', printf('%04d', (SELECT last_seq FROM invoice_counters WHERE shop_id = ? AND fy = ?))),
            'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        shop.id,
        customer.id,
        input.prescription_id ?? null,
        input.delivery_date ?? null,
        JSON.stringify(logoIds),
        fy,
        shop.id,
        fy,
        shop.invoice_format,
        shop.invoice_prefix,
        fy,
        shop.id,
        fy,
        totals.subtotal_paise,
        totals.discount_paise,
        totals.taxable_paise,
        totals.cgst_paise,
        totals.sgst_paise,
        totals.igst_paise,
        totals.round_off_paise,
        totals.total_paise,
         gstApplied ? 1 : 0,
         shop.tax_inclusive,
         firstPayment?.amount_paise ?? 0,
         shopSnapshot,
        customerSnapshot,
        input.notes ?? null,
        actor.id,
        createdAt
      ),
    ...totals.lines.map((line, index) => req.env.DB
      .prepare(
        `INSERT INTO sale_items
           (id, sale_id, sort_order, category_id, product_id, category_name, name, details_json,
           qty, unit_price_paise, gross_paise, discount_paise, hsn, gst_rate_bp, taxable_paise,
          tax_paise, line_total_paise)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        input.id,
        index,
        line.category_id ?? null,
        line.product_id ?? null,
        line.category_name,
        line.category_name,
        line.details_json ?? null,
        line.qty,
        line.unit_price_paise,
        line.gross_paise,
        line.discount_paise,
        null,
        line.gst_rate_bp,
        line.taxable_paise,
        line.tax_paise,
        line.line_total_paise
       )),
    ...(firstPayment ? [
      req.env.DB.prepare(
        `INSERT INTO payments
         (id, sale_id, kind, method, amount_paise, upi_ref, note, received_by, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        firstPayment.id,
        input.id,
        firstPayment.amount_paise === totals.total_paise ? "full" : "advance",
        firstPayment.method,
        firstPayment.amount_paise,
        firstPayment.upi_ref ?? null,
        null,
        actor.id,
        createdAt
      ),
      auditStatement(req.env, {
        userId: actor.id,
        shopId: shop.id,
        action: "payment.add",
        entity: "payments",
        entityId: firstPayment.id,
        metadata: {
          sale_id: input.id,
          kind: firstPayment.amount_paise === totals.total_paise ? "full" : "advance",
          method: firstPayment.method,
          amount_paise: firstPayment.amount_paise
        },
        at: createdAt
      })
    ] : []),
    auditStatement(req.env, {
      userId: actor.id,
      shopId: shop.id,
      action: "sale.create",
      entity: "sales",
      entityId: input.id,
      metadata: { total_paise: totals.total_paise, item_count: totals.lines.length, gst_applied: gstApplied, first_payment: Boolean(firstPayment), delivery_date: input.delivery_date ?? null, logo_count: logoIds.length, billed_by_user_id: billedBy.id, billed_by_name: billedBy.name },
      at: createdAt
    })
  ];

  try {
    await req.env.DB.batch(statements);
  } catch (error) {
    const duplicate = await loadSale(req.env, input.id);
    if (duplicate) {
      await assertShopAccess(req.env, actor.id, actor.role, duplicate.shop_id);
      res.json(await loadSaleDetail(req.env, duplicate));
      return;
    }
    throw new BlazeError(409, "Sale could not be created", { code: "SALE_CONFLICT" });
  }

  const sale = await loadSale(req.env, input.id);
  if (!sale) throw new BlazeError(500, "Sale could not be loaded", { code: "SALE_CREATE_FAILED" });
  if (formatInvoiceNumber(shop.invoice_format, shop.invoice_prefix, sale.fy, sale.seq) !== sale.invoice_no) {
    throw new BlazeError(500, "Invoice number could not be verified", { code: "INVOICE_NUMBER_FAILED" });
  }
  res.status(201).json(await loadSaleDetail(req.env, sale));
};

const listSales: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = parseQuery(req, saleListQuerySchema);
  const shopId = parsed.shop ?? null;
  if (shopId) await assertShopAccess(req.env, actor.id, actor.role, shopId);
  const query = parsed.q ?? "";
  const searchMode = salesSearchMode(query);
  const searchScope = parsed.match ?? "name_phone_invoice";
  const searchTerm = searchMode === "none" ? "" : query.trim();
  const status = parsed.status ?? null;
  const fromValue = parsed.from ?? null;
  const toValue = parsed.to ?? null;
  const from = fromValue ? parseDateBoundary(fromValue, false) : null;
  const to = toValue ? parseDateBoundary(toValue, true) : null;
  const cursor = parsed.cursor ? decodeCursor(parsed.cursor) : null;
  const limit = parsed.limit ?? 25;
  const amount = limit + 1;
  const clauses: string[] = [];
  const bindings: unknown[] = [];
  let usesCustomerSearch = false;
  if (shopId) {
    clauses.push("s.shop_id = ?");
    bindings.push(shopId);
  }
  if (actor.role !== "admin") {
    clauses.push("EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id)");
    bindings.push(actor.id);
  }
  if (status) {
    clauses.push("s.status = ?");
    bindings.push(status);
  }
  if (from) {
    clauses.push("s.created_at >= ?");
    bindings.push(from.value);
  }
  if (to) {
    clauses.push(to.operator === "<" ? "s.created_at < ?" : "s.created_at <= ?");
    bindings.push(to.value);
  }

  if (searchMode === "digits") {
    const sequence = Number.parseInt(searchTerm, 10);
    const customerIds = searchScope === "name_phone_invoice" ? await matchingCustomerIds(req.env, searchTerm, true) : [];
    const searchParts = ["s.seq = ?"];
    const searchBindings: unknown[] = [sequence];
    if (customerIds.length) {
      searchParts.push("s.customer_id IN (SELECT value FROM json_each(?))");
      searchBindings.push(JSON.stringify(customerIds));
      usesCustomerSearch = true;
    }
    clauses.push(`(${searchParts.join(" OR ")})`);
    bindings.push(...searchBindings);
  } else if (searchMode === "text") {
    const customerIds = await matchingCustomerIds(req.env, searchTerm, searchScope === "name_phone_invoice");
    const searchParts: string[] = [];
    const searchBindings: unknown[] = [];
    if (/[A-Za-z/]/u.test(searchTerm)) {
      searchParts.push("s.invoice_no LIKE ? ESCAPE '\\'");
      searchBindings.push(`%${escapeLike(searchTerm)}%`);
    }
    if (customerIds.length) {
      searchParts.push("s.customer_id IN (SELECT value FROM json_each(?))");
      searchBindings.push(JSON.stringify(customerIds));
      usesCustomerSearch = true;
    }
    clauses.push(searchParts.length ? `(${searchParts.join(" OR ")})` : "0");
    bindings.push(...searchBindings);
  }
  if (cursor) {
    clauses.push("(s.created_at < ? OR (s.created_at = ? AND s.id < ?))");
    bindings.push(cursor.created_at, cursor.created_at, cursor.id);
  }
  const rows = await req.env.DB.prepare(
    `SELECT s.id, s.shop_id, s.customer_id, s.prescription_id, s.delivery_date, s.logo_ids, s.fy, s.seq, s.invoice_no, s.status,
            s.subtotal_paise, s.discount_paise, s.taxable_paise, s.cgst_paise, s.sgst_paise,
            s.igst_paise, s.round_off_paise, s.total_paise, s.gst_applied, s.tax_inclusive,
            s.paid_paise,
            s.notes, s.created_by, s.created_at,
            s.cancelled_by, s.cancelled_at, s.cancel_reason,
            sh.name AS shop_name, c.name AS customer_name, c.phone AS customer_phone
       FROM (
         SELECT s.id, s.shop_id, s.customer_id, s.prescription_id, s.delivery_date, s.logo_ids, s.fy, s.seq, s.invoice_no, s.status,
                 s.subtotal_paise, s.discount_paise, s.taxable_paise, s.cgst_paise, s.sgst_paise,
                 s.igst_paise, s.round_off_paise, s.total_paise, s.gst_applied, s.tax_inclusive,
                 s.paid_paise,
                 s.notes, s.created_by, s.created_at,
                 s.cancelled_by, s.cancelled_at, s.cancel_reason
            FROM sales AS s${usesCustomerSearch ? " INDEXED BY idx_sales_customer" : searchMode === "digits" && shopId && searchScope === "name_invoice" ? " INDEXED BY idx_sales_shop_seq" : ""}
          WHERE ${clauses.length ? clauses.join(" AND ") : "1 = 1"}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ?
       ) AS s
       INNER JOIN shops AS sh ON sh.id = s.shop_id
       INNER JOIN customers AS c ON c.id = s.customer_id
      ORDER BY s.created_at DESC, s.id DESC`
  ).bind(...bindings, amount).all<SaleListBaseRow>();
  const hasNext = rows.results.length > limit;
  const basePage = hasNext ? rows.results.slice(0, limit) : rows.results;
  const page = basePage satisfies SaleListRow[];
  const last = page.at(-1);
  res.json({
    sales: page.map(responseSaleList),
    next_cursor: hasNext && last ? encodeCursor(last.created_at, last.id) : null
  });
};

const getSale: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const sale = await loadSale(req.env, req.params.id);
  if (!sale) throw new BlazeError(404, "Sale not found", { code: "SALE_NOT_FOUND" });
  await assertShopAccess(req.env, actor.id, actor.role, sale.shop_id);
  res.json(await loadSaleDetail(req.env, sale));
};

async function loadPaymentShop(env: Env, shopId: string): Promise<Pick<ShopSaleRow, "upi_vpa">> {
  const shop = await env.DB.prepare("SELECT upi_vpa FROM shops WHERE id = ?").bind(shopId).first<Pick<ShopSaleRow, "upi_vpa">>();
  if (!shop) throw new BlazeError(404, "Shop not found", { code: "SHOP_NOT_FOUND" });
  return shop;
}

function assertUpiConfigured(method: string, shop: Pick<ShopSaleRow, "upi_vpa">): void {
  if (method === "upi" && !shop.upi_vpa?.trim()) throw new BlazeError(422, "This shop has no UPI ID configured", { code: "UPI_NOT_CONFIGURED" });
}

const addPayment: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, paymentCreateSchema);
  const sale = await loadSale(req.env, req.params.id);
  if (!sale) throw new BlazeError(404, "Sale not found", { code: "SALE_NOT_FOUND" });
  await assertShopAccess(req.env, actor.id, actor.role, sale.shop_id);
  const existingPayment = await paymentForSale(req.env, input.id);
  if (existingPayment) {
    if (existingPayment.sale_id !== sale.id || existingPayment.kind !== "balance") throw new BlazeError(409, "Payment ID is already in use", { code: "PAYMENT_CONFLICT" });
    res.json(await loadSaleDetail(req.env, sale));
    return;
  }
  if (sale.status === "cancelled") throw new BlazeError(409, "Cancelled sales cannot receive payments", { code: "SALE_CANCELLED" });
  const shop = await loadPaymentShop(req.env, sale.shop_id);
  assertUpiConfigured(input.method, shop);
  const receivedAt = new Date().toISOString();
  try {
    const results = await req.env.DB.batch([
      req.env.DB.prepare(
        `INSERT INTO payments (id, sale_id, kind, method, amount_paise, upi_ref, note, received_by, received_at)
         SELECT ?, ?, 'balance', ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
            SELECT 1 FROM sales AS sale_guard
            WHERE sale_guard.id = ? AND sale_guard.status = 'active'
              AND ? <= sale_guard.total_paise - sale_guard.paid_paise
          )`
       ).bind(input.id, sale.id, input.method, input.amount_paise, input.upi_ref ?? null, input.note ?? null, actor.id, receivedAt, sale.id, input.amount_paise),
       req.env.DB.prepare(
         "UPDATE sales SET paid_paise = paid_paise + ? WHERE id = ? AND changes() = 1"
       ).bind(input.amount_paise, sale.id),
       conditionalAuditStatement(req.env, {
        userId: actor.id,
        shopId: sale.shop_id,
        action: "payment.add",
        entity: "payments",
        entityId: input.id,
        metadata: { sale_id: sale.id, kind: "balance", method: input.method, amount_paise: input.amount_paise },
        at: receivedAt
       })
    ]);
    if (results[0].meta.changes === 0) {
      const duplicate = await paymentForSale(req.env, input.id);
      if (duplicate?.sale_id === sale.id && duplicate.kind === "balance") {
        res.json(await loadSaleDetail(req.env, sale));
        return;
      }
      if (duplicate) throw new BlazeError(409, "Payment ID is already in use", { code: "PAYMENT_CONFLICT" });
      const current = await loadSale(req.env, sale.id);
      if (current?.status === "cancelled") throw new BlazeError(409, "Cancelled sales cannot receive payments", { code: "SALE_CANCELLED" });
      throw new BlazeError(422, "Payment cannot exceed the current balance", { code: "OVERPAYMENT" });
    }
  } catch (error) {
    if (error instanceof BlazeError) throw error;
    const duplicate = await paymentForSale(req.env, input.id);
    if (duplicate?.sale_id === sale.id && duplicate.kind === "balance") {
      res.json(await loadSaleDetail(req.env, sale));
      return;
    }
    if (duplicate) throw new BlazeError(409, "Payment ID is already in use", { code: "PAYMENT_CONFLICT" });
    const paidAfterConflict = await paidForSale(req.env, sale.id);
    if (input.amount_paise > Math.max(0, sale.total_paise - paidAfterConflict)) {
      throw new BlazeError(422, "Payment cannot exceed the current balance", { code: "OVERPAYMENT" });
    }
    throw error;
  }
  if (!(await paymentForSale(req.env, input.id))) {
    const currentSale = await loadSale(req.env, sale.id);
    if (currentSale?.status === "cancelled") throw new BlazeError(409, "Cancelled sales cannot receive payments", { code: "SALE_CANCELLED" });
    throw new BlazeError(422, "Payment cannot exceed the current balance", { code: "OVERPAYMENT" });
  }
  res.status(201).json(await loadSaleDetail(req.env, sale));
};

const refundSale: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, refundCreateSchema);
  const sale = await loadSale(req.env, req.params.id);
  if (!sale) throw new BlazeError(404, "Sale not found", { code: "SALE_NOT_FOUND" });
  const existingPayment = await paymentForSale(req.env, input.id);
  if (existingPayment) {
    if (existingPayment.sale_id !== sale.id || existingPayment.kind !== "refund") throw new BlazeError(409, "Payment ID is already in use", { code: "PAYMENT_CONFLICT" });
    res.json(await loadSaleDetail(req.env, sale));
    return;
  }
  const paymentShop = await loadPaymentShop(req.env, sale.shop_id);
  assertUpiConfigured(input.method, paymentShop);
  const receivedAt = new Date().toISOString();
  try {
    await req.env.DB.batch([
      req.env.DB.prepare(
        `INSERT INTO payments (id, sale_id, kind, method, amount_paise, upi_ref, note, received_by, received_at)
         SELECT ?, ?, 'refund', ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
            SELECT 1 FROM sales AS sale_guard
            WHERE sale_guard.id = ? AND ? <= sale_guard.paid_paise
          )`
       ).bind(input.id, sale.id, input.method, input.amount_paise, input.upi_ref ?? null, input.note ?? null, actor.id, receivedAt, sale.id, input.amount_paise),
       req.env.DB.prepare(
         "UPDATE sales SET paid_paise = paid_paise - ? WHERE id = ? AND changes() = 1"
       ).bind(input.amount_paise, sale.id),
       conditionalAuditStatement(req.env, {
        userId: actor.id,
        shopId: sale.shop_id,
        action: "payment.refund",
        entity: "payments",
        entityId: input.id,
        metadata: { sale_id: sale.id, kind: "refund", method: input.method, amount_paise: input.amount_paise },
        at: receivedAt
       })
    ]);
  } catch (error) {
    const duplicate = await paymentForSale(req.env, input.id);
    if (duplicate?.sale_id === sale.id && duplicate.kind === "refund") {
      res.json(await loadSaleDetail(req.env, sale));
      return;
    }
    if (duplicate) throw new BlazeError(409, "Payment ID is already in use", { code: "PAYMENT_CONFLICT" });
    const paidAfterConflict = await paidForSale(req.env, sale.id);
    if (input.amount_paise > paidAfterConflict) throw new BlazeError(422, "Refund cannot exceed the amount paid", { code: "REFUND_EXCEEDS_PAID" });
    throw error;
  }
  const recorded = await paymentForSale(req.env, input.id);
  if (recorded && (recorded.sale_id !== sale.id || recorded.kind !== "refund")) {
    throw new BlazeError(409, "Payment ID is already in use", { code: "PAYMENT_CONFLICT" });
  }
  if (!recorded) {
    throw new BlazeError(422, "Refund cannot exceed the amount paid", { code: "REFUND_EXCEEDS_PAID" });
  }
  res.status(201).json(await loadSaleDetail(req.env, sale));
};

const cancelSale: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, cancelSaleSchema);
  const sale = await loadSale(req.env, req.params.id);
  if (!sale) throw new BlazeError(404, "Sale not found", { code: "SALE_NOT_FOUND" });
  if (sale.status === "cancelled") {
    res.json(await loadSaleDetail(req.env, sale));
    return;
  }
  const cancelledAt = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB.prepare("UPDATE sales SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ? AND status = 'active'").bind(actor.id, cancelledAt, input.reason, sale.id),
    conditionalAuditStatement(req.env, {
      userId: actor.id,
      shopId: sale.shop_id,
      action: "sale.cancel",
      entity: "sales",
      entityId: sale.id,
      metadata: { invoice_no: sale.invoice_no, reason: input.reason },
      at: cancelledAt
    })
  ]);
  const cancelled = await loadSale(req.env, sale.id);
  if (!cancelled) throw new BlazeError(500, "Sale could not be loaded", { code: "SALE_CANCEL_FAILED" });
  res.json(await loadSaleDetail(req.env, cancelled));
};

export function salesRouter(): Router<Env> {
  const router = new Router<Env>();
  router.post("/", requireAuth, createSale);
  router.get("/", requireAuth, listSales);
  router.post("/:id/payments", requireAuth, addPayment);
  router.post("/:id/refund", requireAuth, requireRole("admin"), refundSale);
  router.post("/:id/cancel", requireAuth, requireRole("admin"), cancelSale);
  router.get("/:id", requireAuth, getSale);
  return router;
}
