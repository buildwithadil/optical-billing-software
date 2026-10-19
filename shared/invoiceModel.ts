import { formatINR } from "./money";
import { paperFormatFromSnapshot, type PaperFormat } from "./paper-format";
import { formatAxis, formatRxValue } from "./rx";

export type InvoicePaymentKind = "full" | "advance" | "balance" | "refund";
export type InvoicePaymentMethod = "cash" | "upi";

/** The saved shop snapshot fields used by an invoice. No live shop is read. */
export interface InvoiceShopSnapshot {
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
  invoice_header: string | null;
  invoice_footer: string | null;
  invoice_terms: string | null;
  logo_data_url?: string | null;
  logo_asset_id?: string | null;
  invoice_accent?: string | null;
  paper_format?: PaperFormat;
  paper_size?: "A4" | "THERMAL80";
  billed_by: string | null;
}

/** The saved customer snapshot fields used by an invoice. */
export interface InvoiceCustomerSnapshot {
  name: string;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  address: string | null;
  state_code: string | null;
}

/** A sale item snapshot. Details are intentionally not exposed in the model. */
export interface InvoiceItemSnapshot {
  id: string;
  category_name: string;
  name: string;
  details_json: string | null;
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

export interface InvoicePrescriptionSnapshot {
  rx_date: string;
  r_sph: number | null;
  r_cyl: number | null;
  r_axis: number | null;
  r_add: number | null;
  l_sph: number | null;
  l_cyl: number | null;
  l_axis: number | null;
  l_add: number | null;
  pd_total: number | null;
  r_pd: number | null;
  l_pd: number | null;
  r_va: string | null;
  l_va: string | null;
  purpose: string | null;
  doctor_name: string | null;
  notes: string | null;
}

/** The saved sale fields consumed by buildInvoiceModel. */
export interface InvoiceSaleSnapshot {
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
  shop_snapshot: InvoiceShopSnapshot;
  customer_snapshot: InvoiceCustomerSnapshot;
  items: readonly InvoiceItemSnapshot[];
  prescription?: InvoicePrescriptionSnapshot | null;
  notes: string | null;
  created_at: string;
  delivery_date?: string | null;
  logo_ids?: readonly string[];
  /** Resolved from the immutable sale asset reference; retained in offline cache. */
  shop_logo_data_url?: string | null;
}

export interface InvoicePaymentSnapshot {
  id: string;
  kind: InvoicePaymentKind;
  method: InvoicePaymentMethod;
  amount_paise: number;
  upi_ref: string | null;
  note: string | null;
  received_by: string;
  received_at: string;
}

export interface InvoiceMoney {
  paise: number;
  text: string;
}

export interface InvoiceHeaderModel {
  shop_name: string;
  legal_name: string | null;
  address: string;
  phone: string | null;
  email: string | null;
  logo_data_url: string | null;
  note: string | null;
  invoice_no: string;
  invoice_date: string;
  invoice_time: string;
}

export interface InvoiceCustomerModel {
  name: string;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  address: string | null;
}

export interface InvoiceItemRow {
  /** Main item label: the saved category name. */
  category: string;
  /** Muted secondary item label: the saved lens name, if present. */
  lens: string | null;
  category_main_label: string;
  lens_muted_label: string | null;
  qty: number;
  rate: InvoiceMoney;
  amount: InvoiceMoney;
  tax: InvoiceMoney | null;
  gst_rate_bp: number | null;
  gst_rate: string | null;
}

export interface InvoicePrescriptionRow {
  eye: "R" | "L";
  sph: string | null;
  cyl: string | null;
  axis: string | null;
  add: string | null;
}

export interface InvoiceVisionModel {
  right: string | null;
  left: string | null;
}

export interface InvoicePrescriptionModel {
  date: string;
  rows: InvoicePrescriptionRow[];
  pd: string | null;
  pd_text: string | null;
  vision: InvoiceVisionModel | null;
  purpose: string | null;
  notes: string | null;
}

export interface InvoiceGstGroup {
  rate_bp: number;
  rate_label: string;
  taxable: InvoiceMoney;
  tax: InvoiceMoney;
  cgst: InvoiceMoney | null;
  sgst: InvoiceMoney | null;
  igst: InvoiceMoney | null;
}

export interface InvoiceGstModel {
  wording: "GST";
  gstin: string | null;
  split: "cgst_sgst" | "igst";
  groups: InvoiceGstGroup[];
}

export interface InvoiceTotalsModel {
  gross: InvoiceMoney;
  discount: InvoiceMoney | null;
  gst: InvoiceGstModel | null;
  round_off: InvoiceMoney | null;
  total: InvoiceMoney;
  received: InvoiceMoney;
  balance: InvoiceMoney;
  paid_in_full: boolean;
  payment_status: "Paid" | "Due" | "Cancelled";
}

export interface InvoicePaymentLine {
  id: string;
  kind: InvoicePaymentKind;
  method: InvoicePaymentMethod;
  amount: InvoiceMoney;
  date: string;
  time: string;
  upi_ref: string | null;
  note: string | null;
  received_by: string;
  label: string;
}

export interface InvoicePaymentOverflow {
  count: number;
  net_paise: number;
  net: InvoiceMoney;
}

export interface InvoicePaymentsModel {
  lines: InvoicePaymentLine[];
  limit: number;
  total_count: number;
  shown_count: number;
  overflow: InvoicePaymentOverflow | null;
  empty_label: string;
}

export interface InvoiceColumnsModel {
  item: "Item";
  qty: "Qty";
  rate: "Rate";
  tax: "GST %" | null;
  amount: "Amount";
}

export interface InvoiceModel {
  paper_format: PaperFormat;
  accent: string | null;
  header: InvoiceHeaderModel;
  title: "Invoice" | "Tax Invoice";
  gstin: string | null;
  columns: InvoiceColumnsModel;
  customer: InvoiceCustomerModel;
  doctor: string | null;
  remark: string | null;
  delivery_date: string | null;
  items: InvoiceItemRow[];
  prescription: InvoicePrescriptionModel | null;
  totals: InvoiceTotalsModel;
  payments: InvoicePaymentsModel;
  terms: string | null;
  logo_ids: string[];
  billed_by: string | null;
  cancelled: boolean;
  cancelled_label: "CANCELLED" | null;
}

export const PRINTABLE_PAYMENT_LINE_LIMIT = 4;

function textOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

function validCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Format a stored ISO timestamp or YYYY-MM-DD calendar date as dd/mm/yyyy in IST. */
export function formatInvoiceDateIST(value: string): string {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!validCalendarDate(year, month, day)) throw new Error("Invalid invoice date");
    return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("Invalid invoice date");
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Kolkata"
  }).formatToParts(date);
  const get = (type: "day" | "month" | "year") => parts.find((part) => part.type === type)?.value;
  const day = get("day");
  const month = get("month");
  const year = get("year");
  if (!day || !month || !year) throw new Error("Unable to format invoice date");
  return `${day}/${month}/${year}`;
}

function formatInvoiceTimeIST(value: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata"
  }).formatToParts(new Date(value));
  const hour = parts.find((part) => part.type === "hour")?.value;
  const minute = parts.find((part) => part.type === "minute")?.value;
  if (!hour || !minute) throw new Error("Unable to format invoice time");
  return `${hour}:${minute}`;
}

function money(paise: number, prefix = ""): InvoiceMoney {
  return { paise, text: `${prefix}${formatINR(Math.abs(paise))}` };
}

function signedMoney(paise: number): InvoiceMoney {
  if (paise === 0) return money(0);
  return money(paise, paise < 0 ? "− " : "+ ");
}

function receivedMoney(paise: number): InvoiceMoney {
  return paise < 0 ? money(paise, "− ") : money(paise);
}

function discountMoney(paise: number): InvoiceMoney {
  return money(paise, "− ");
}

function addressFor(shop: InvoiceShopSnapshot): string {
  return [shop.address, shop.city, shop.state, shop.pincode]
    .map((part) => textOrNull(part))
    .filter((part): part is string => part !== null)
    .join(", ");
}

function phoneLineFor(shop: InvoiceShopSnapshot): string | null {
  const phones = [shop.phone, shop.phone2]
    .map((value) => textOrNull(value))
    .filter((value): value is string => value !== null);
  return phones.length ? [...new Set(phones)].join(", ") : null;
}

function lensNameFor(item: InvoiceItemSnapshot): string | null {
  const scalar = textOrNull(item.lens_name);
  if (scalar) return scalar;
  if (!item.details_json) return null;
  try {
    const parsed: unknown = JSON.parse(item.details_json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const entry = Object.entries(parsed).find(([key]) => key.trim().toLowerCase() === "lens_name");
    return entry && typeof entry[1] === "string" ? textOrNull(entry[1]) : null;
  } catch {
    return null;
  }
}

function rateLabel(rateBp: number): string {
  const percentage = rateBp / 100;
  return `${Number.isInteger(percentage) ? percentage : percentage.toFixed(2).replace(/0+$/u, "")}%`;
}

function nullableRxValue(value: number | null, axis = false): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return axis ? formatAxis(value) : formatRxValue(value);
}

function prescriptionModel(prescription: InvoicePrescriptionSnapshot | null | undefined): InvoicePrescriptionModel | null {
  if (!prescription) return null;
  const pd = prescription.pd_total !== null && Number.isFinite(prescription.pd_total)
    ? String(prescription.pd_total)
    : [prescription.r_pd, prescription.l_pd]
      .filter((value): value is number => value !== null && Number.isFinite(value))
      .join(" / ") || null;
  const rightVision = textOrNull(prescription.r_va);
  const leftVision = textOrNull(prescription.l_va);
  return {
    date: formatInvoiceDateIST(prescription.rx_date),
    rows: [
      { eye: "R", sph: nullableRxValue(prescription.r_sph), cyl: nullableRxValue(prescription.r_cyl), axis: nullableRxValue(prescription.r_axis, true), add: nullableRxValue(prescription.r_add) },
      { eye: "L", sph: nullableRxValue(prescription.l_sph), cyl: nullableRxValue(prescription.l_cyl), axis: nullableRxValue(prescription.l_axis, true), add: nullableRxValue(prescription.l_add) }
    ],
    pd,
    pd_text: pd ? `PD: ${pd} mm` : null,
    vision: rightVision || leftVision ? { right: rightVision, left: leftVision } : null,
    purpose: textOrNull(prescription.purpose),
    notes: textOrNull(prescription.notes)
  };
}

function gstModel(sale: InvoiceSaleSnapshot): InvoiceGstModel | null {
  if (!sale.gst_applied) return null;
  const interstate = Boolean(
    textOrNull(sale.shop_snapshot.state_code) &&
    textOrNull(sale.customer_snapshot.state_code) &&
    sale.shop_snapshot.state_code !== sale.customer_snapshot.state_code
  );
  const groups = new Map<number, { taxable: number; tax: number; cgst: number; sgst: number; igst: number }>();
  for (const item of sale.items) {
    const current = groups.get(item.gst_rate_bp) ?? { taxable: 0, tax: 0, cgst: 0, sgst: 0, igst: 0 };
    current.taxable += item.taxable_paise;
    current.tax += item.tax_paise;
    if (interstate) current.igst += item.tax_paise;
    else {
      current.cgst += Math.floor(item.tax_paise / 2);
      current.sgst += item.tax_paise - Math.floor(item.tax_paise / 2);
    }
    groups.set(item.gst_rate_bp, current);
  }
  return {
    wording: "GST",
    gstin: textOrNull(sale.shop_snapshot.gstin),
    split: interstate ? "igst" : "cgst_sgst",
    groups: [...groups.entries()].map(([rateBp, values]) => ({
      rate_bp: rateBp,
      rate_label: rateLabel(rateBp),
      taxable: money(values.taxable),
      tax: money(values.tax),
      cgst: interstate ? null : money(values.cgst),
      sgst: interstate ? null : money(values.sgst),
      igst: interstate ? money(values.igst) : null
    }))
  };
}

function paymentLine(payment: InvoicePaymentSnapshot): InvoicePaymentLine {
  const date = formatInvoiceDateIST(payment.received_at);
  const time = formatInvoiceTimeIST(payment.received_at);
  const method = payment.method.toUpperCase() as InvoicePaymentMethod;
  const ref = textOrNull(payment.upi_ref);
  return {
    id: payment.id,
    kind: payment.kind,
    method: payment.method,
    amount: money(payment.amount_paise, payment.kind === "refund" ? "− " : ""),
    date,
    time,
    upi_ref: ref,
    note: textOrNull(payment.note),
    received_by: payment.received_by,
    label: `${date} · ${payment.kind} · ${method}${ref ? ` · UTR ${ref}` : ""}`
  };
}

function paymentsModel(payments: readonly InvoicePaymentSnapshot[]): InvoicePaymentsModel {
  const shown = payments.slice(0, PRINTABLE_PAYMENT_LINE_LIMIT);
  const overflowPayments = payments.slice(PRINTABLE_PAYMENT_LINE_LIMIT);
  const net = (payment: InvoicePaymentSnapshot) => payment.kind === "refund" ? -payment.amount_paise : payment.amount_paise;
  const overflowNet = overflowPayments.reduce((sum, payment) => sum + net(payment), 0);
  return {
    lines: shown.map(paymentLine),
    limit: PRINTABLE_PAYMENT_LINE_LIMIT,
    total_count: payments.length,
    shown_count: shown.length,
    overflow: overflowPayments.length ? { count: overflowPayments.length, net_paise: overflowNet, net: receivedMoney(overflowNet) } : null,
    empty_label: "No payments recorded."
  };
}

/** Build renderer-neutral printable content from a saved sale snapshot and payment ledger. */
export function buildInvoiceModel(
  sale: InvoiceSaleSnapshot,
  payments: readonly InvoicePaymentSnapshot[]
): InvoiceModel {
  const gst = gstModel(sale);
  const prescription = prescriptionModel(sale.prescription);
  const cancelled = sale.status === "cancelled";
  const receivedPaise = payments.reduce(
    (sum, payment) => sum + (payment.kind === "refund" ? -payment.amount_paise : payment.amount_paise),
    0
  );
  const balancePaise = sale.total_paise - receivedPaise;
  const discount = sale.discount_paise > 0 ? discountMoney(sale.discount_paise) : null;
  const roundOff = sale.round_off_paise !== 0 ? signedMoney(sale.round_off_paise) : null;
  const title = sale.gst_applied ? "Tax Invoice" : "Invoice";
  const shop = sale.shop_snapshot;
  const customer = sale.customer_snapshot;

  return {
    header: {
      shop_name: shop.name,
      legal_name: textOrNull(shop.legal_name),
      address: addressFor(shop),
       phone: phoneLineFor(shop),
      email: textOrNull(shop.email),
      logo_data_url: sale.shop_logo_data_url === undefined ? textOrNull(shop.logo_data_url) : textOrNull(sale.shop_logo_data_url),
      note: textOrNull(shop.invoice_header),
      invoice_no: sale.invoice_no,
      invoice_date: formatInvoiceDateIST(sale.created_at),
      invoice_time: formatInvoiceTimeIST(sale.created_at)
    },
    title,
    gstin: gst?.gstin ?? null,
    paper_format: paperFormatFromSnapshot(shop),
    accent: textOrNull(shop.invoice_accent),
    columns: { item: "Item", qty: "Qty", rate: "Rate", tax: sale.gst_applied ? "GST %" : null, amount: "Amount" },
    customer: {
      name: customer.name,
      phone: customer.phone,
      alt_phone: textOrNull(customer.alt_phone),
      email: textOrNull(customer.email),
      address: textOrNull(customer.address)
    },
    doctor: textOrNull(sale.prescription?.doctor_name),
    remark: textOrNull(sale.notes),
    delivery_date: sale.delivery_date ? formatInvoiceDateIST(sale.delivery_date) : null,
    items: sale.items.map((item) => {
      const lens = lensNameFor(item);
      const legacyName = textOrNull(item.name) && item.name.trim() !== item.category_name.trim() ? textOrNull(item.name) : null;
      const mutedLabel = [...new Set([legacyName, lens].filter((value): value is string => value !== null))].join(" · ") || null;
      return {
        category: item.category_name,
        lens: mutedLabel,
        category_main_label: item.category_name,
        lens_muted_label: mutedLabel,
        qty: item.qty,
        rate: money(item.unit_price_paise),
        amount: money(item.line_total_paise),
        tax: sale.gst_applied ? money(item.tax_paise) : null,
        gst_rate_bp: sale.gst_applied ? item.gst_rate_bp : null,
        gst_rate: sale.gst_applied ? rateLabel(item.gst_rate_bp) : null
      };
    }),
    prescription,
    totals: {
      gross: money(sale.subtotal_paise),
      discount,
      gst,
      round_off: roundOff,
      total: money(sale.total_paise),
      received: receivedMoney(receivedPaise),
      balance: receivedMoney(balancePaise),
      paid_in_full: !cancelled && balancePaise === 0,
      payment_status: cancelled ? "Cancelled" : balancePaise === 0 ? "Paid" : "Due"
    },
    payments: paymentsModel(payments),
    terms: textOrNull(shop.invoice_terms),
    logo_ids: [...(sale.logo_ids ?? [])],
    billed_by: textOrNull(shop.billed_by),
    cancelled,
    cancelled_label: cancelled ? "CANCELLED" : null
  };
}
