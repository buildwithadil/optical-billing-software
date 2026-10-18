import type { jsPDF } from "jspdf";
import { formatINR } from "../../../shared/money";
import { paperFormatFromSnapshot } from "../../../shared/paper-format";
import { formatAxis, formatRxValue } from "../../../shared/rx";
import interTtf from "./fonts/Inter.ttf?inline";
import { lensNameForItem, type SaleItemSnapshot, type SaleResponse } from "./sales";

const MM = 72 / 25.4;
const MAX_ROLL_HEIGHT = 14400;
type Colour = [number, number, number];
type Draw = (pdf: jsPDF) => void;
interface Page { draw: Draw[]; bottom: number; }

export function invoicePdfFilename(invoiceNumber: string): string {
  return `${invoiceNumber.replaceAll("/", "-")}.pdf`;
}

function date(value: string, withTime = false): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", ...(withTime ? { timeStyle: "short" as const } : {}), timeZone: "Asia/Kolkata"
  }).format(new Date(value));
}

function itemDetails(item: SaleItemSnapshot): string {
  const details: string[] = [];
  try {
    const parsed: unknown = JSON.parse(item.details_json ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        if (["hsn", "lens_name"].includes(key.trim().toLowerCase()) || typeof value !== "string" || !value.trim()) continue;
        details.push(`${key.replaceAll("_", " ")}: ${value}`);
      }
    }
  } catch { /* Legacy invoices can have empty or invalid details. */ }
  const lens = lensNameForItem(item);
  if (lens) details.unshift(`Lens name: ${lens}`);
  return details.join(" · ");
}

/** Plan wrapped text before drawing so a thermal roll can have its actual content height. */
class Layout {
  readonly pages: Page[] = [];
  private y = 0;
  private page!: Page;
  readonly contentWidth: number;

  constructor(
    private pdf: jsPDF, readonly width: number, readonly height: number,
    readonly margin: number, readonly fontSize: number, private sale: SaleResponse
  ) {
    this.contentWidth = width - margin * 2;
    this.nextPage();
  }

  private nextPage(): void {
    this.page = { draw: [], bottom: this.margin };
    this.pages.push(this.page);
    this.y = this.margin;
    if (this.pages.length > 1) this.text(`${this.sale.invoice_no} · continued`, this.fontSize);
    if (this.sale.status === "cancelled") this.text("CANCELLED", 14, [180, 30, 30]);
  }

  private reserve(height: number): void {
    if (this.y + height > this.height - this.margin) this.nextPage();
  }

  private wrap(value: string, width: number, size: number): string[] {
    this.pdf.setFontSize(size);
    return this.pdf.splitTextToSize(value, width) as string[];
  }

  private line(value: string, x: number, y: number, size: number, colour: Colour, align: "left" | "right" = "left"): void {
    this.page.draw.push((pdf) => {
      pdf.setFont("Inter", "normal").setFontSize(size).setTextColor(...colour);
      pdf.text(value, x, y + size, { align });
    });
  }

  text(value: string, size = this.fontSize, colour: Colour = [30, 30, 30]): void {
    const lineHeight = size * 1.3;
    for (const line of this.wrap(value, this.contentWidth, size)) {
      this.reserve(lineHeight);
      this.line(line, this.margin, this.y, size, colour);
      this.y += lineHeight;
      this.page.bottom = this.y;
    }
  }

  pair(label: string, value: string, size = this.fontSize): void {
    const gap = 8;
    const valueWidth = Math.min(this.contentWidth * 0.55, Math.max(this.contentWidth * 0.35, this.pdf.setFontSize(size).getTextWidth(value)));
    const left = this.wrap(label, this.contentWidth - valueWidth - gap, size);
    const right = this.wrap(value, valueWidth, size);
    const lineHeight = size * 1.3;
    for (let index = 0; index < Math.max(left.length, right.length); index++) {
      this.reserve(lineHeight);
      if (left[index]) this.line(left[index], this.margin, this.y, size, [30, 30, 30]);
      if (right[index]) this.line(right[index], this.width - this.margin, this.y, size, [30, 30, 30], "right");
      this.y += lineHeight;
      this.page.bottom = this.y;
    }
  }

  columns(values: string[]): void {
    const width = this.contentWidth / values.length;
    const cells = values.map((value) => this.wrap(value, width - 4, this.fontSize));
    const lineHeight = this.fontSize * 1.3;
    for (let index = 0; index < Math.max(...cells.map((cell) => cell.length)); index++) {
      this.reserve(lineHeight);
      cells.forEach((cell, column) => {
        if (cell[index]) this.line(cell[index], this.margin + column * width, this.y, this.fontSize, [30, 30, 30]);
      });
      this.y += lineHeight;
      this.page.bottom = this.y;
    }
  }

  section(title: string): void {
    this.reserve(this.fontSize * 4);
    this.gap(5);
    const y = this.y;
    this.page.draw.push((pdf) => { pdf.setDrawColor(210).setLineWidth(0.4).line(this.margin, y, this.width - this.margin, y); });
    this.gap(4);
    this.text(title, this.fontSize + 1);
    this.gap(2);
  }

  gap(amount: number): void { this.y += amount; }

  logo(dataUrl: string): void {
    try {
      const image = this.pdf.getImageProperties(dataUrl);
      const scale = Math.min(36 / image.width, 30 / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      this.reserve(height + 4);
      const y = this.y;
      this.page.draw.push((pdf) => { pdf.addImage(dataUrl, image.fileType, this.margin, y, width, height); });
      this.y += height + 4;
      this.page.bottom = this.y;
    } catch { /* A damaged legacy logo should not prevent sharing the invoice. */ }
  }
}

/** Browser-only vector PDF. All content and amounts are read from the saved sale. */
export async function buildInvoicePdf(sale: SaleResponse): Promise<jsPDF> {
  const { jsPDF: Pdf } = await import("jspdf");
  const format = paperFormatFromSnapshot(sale.shop_snapshot);
  const thermal = format === "THERMAL80";
  const dimensions = format === "5X7" ? [360, 504] : format === "A4" ? [595.28, 841.89] : [80 * MM, MAX_ROLL_HEIGHT];
  const pdf = new Pdf({ unit: "pt", format: dimensions, orientation: "portrait", putOnlyUsedFonts: true, compress: false });
  pdf.addFileToVFS("Inter.ttf", interTtf.slice(interTtf.indexOf(",") + 1));
  pdf.addFont("Inter.ttf", "Inter", "normal");
  pdf.setFont("Inter", "normal");
  pdf.setProperties({ title: `${sale.gst_applied ? "Tax Invoice" : "Invoice"} ${sale.invoice_no}`, author: sale.shop_snapshot.name });

  const layout = new Layout(pdf, dimensions[0], dimensions[1], thermal ? 4 * MM : format === "5X7" ? 6 * MM : 10 * MM, format === "A4" ? 10 : 8, sale);
  const shop = sale.shop_snapshot;
  const customer = sale.customer_snapshot;
  const accent: Colour = /^#[0-9a-f]{6}$/iu.test(shop.invoice_accent ?? "")
    ? [1, 3, 5].map((offset) => parseInt(shop.invoice_accent!.slice(offset, offset + 2), 16)) as Colour
    : [30, 30, 30];
  if (shop.logo_data_url) layout.logo(shop.logo_data_url);
  layout.text(shop.name, 14, accent);
  if (shop.legal_name && shop.legal_name !== shop.name) layout.text(shop.legal_name);
  layout.text([shop.address, shop.city, shop.state, shop.pincode].filter(Boolean).join(", ") || "—");
  if (shop.phone) layout.text(shop.phone);
  if (shop.email) layout.text(shop.email);
  layout.gap(4);
  layout.text(sale.gst_applied ? "Tax Invoice" : "Invoice", 12, accent);
  if (sale.gst_applied) layout.text(`GSTIN: ${shop.gstin ?? ""}`);
  if (shop.invoice_header) layout.text(shop.invoice_header);
  layout.text(`Billed by: ${shop.billed_by ?? "Unknown"}`);
  layout.pair("Invoice no.", sale.invoice_no);
  layout.pair("Date", date(sale.created_at));
  layout.gap(4);
  layout.text(`Bill to: ${customer.name}`);
  layout.text(customer.phone);
  if (customer.address) layout.text(customer.address);

  layout.section("Items");
  for (const item of sale.items) {
    layout.text(item.category_name, layout.fontSize + 1);
    if (item.name !== item.category_name) layout.text(item.name, layout.fontSize, [100, 100, 100]);
    const details = itemDetails(item);
    if (details) layout.text(details, layout.fontSize, [100, 100, 100]);
    layout.pair(`Qty: ${item.qty} × Rate: ${formatINR(item.unit_price_paise)}`, `Amount: ${formatINR(item.line_total_paise)}`);
    if (sale.gst_applied) layout.pair("Tax", formatINR(item.tax_paise));
    layout.gap(4);
  }

  layout.section("Totals");
  layout.pair("Subtotal", formatINR(sale.subtotal_paise));
  layout.pair("Discount", `− ${formatINR(sale.discount_paise)}`);
  if (sale.gst_applied) {
    layout.pair("Taxable value", formatINR(sale.taxable_paise));
    const interstate = shop.state_code && customer.state_code && shop.state_code !== customer.state_code;
    if (interstate) layout.pair("IGST", formatINR(sale.igst_paise));
    else {
      layout.pair("CGST", formatINR(sale.cgst_paise));
      layout.pair("SGST", formatINR(sale.sgst_paise));
    }
  }
  layout.pair("Round-off", sale.round_off_paise === 0 ? formatINR(0) : `${sale.round_off_paise < 0 ? "−" : "+"} ${formatINR(Math.abs(sale.round_off_paise))}`);
  layout.pair("Total", formatINR(sale.total_paise), layout.fontSize + 2);

  layout.section("Payments received");
  if (!sale.payments.length) layout.text("No payments recorded.");
  for (const payment of sale.payments) {
    layout.pair(`${date(payment.received_at, true)} · ${payment.kind} · ${payment.method.toUpperCase()}${payment.upi_ref ? ` · UTR ${payment.upi_ref}` : ""}`,
      `${payment.kind === "refund" ? "− " : ""}${formatINR(payment.amount_paise)}`);
  }
  layout.gap(3);
  layout.pair("Paid", formatINR(sale.paid_paise));
  layout.pair("Balance due", formatINR(sale.balance_paise));
  layout.pair("Status", sale.payment_status);

  const rx = sale.prescription;
  if (rx) {
    layout.section("Prescription");
    layout.columns(["Eye", "SPH", "CYL", "AXIS", "ADD"]);
    for (const eye of ["r", "l"] as const) {
      layout.columns([eye.toUpperCase(), formatRxValue(rx[`${eye}_sph`]), formatRxValue(rx[`${eye}_cyl`]), formatAxis(rx[`${eye}_axis`]), formatRxValue(rx[`${eye}_add`])]);
    }
    const pd = rx.pd_total !== null ? String(rx.pd_total) : [rx.r_pd, rx.l_pd].filter((value) => value !== null).join(" / ") || "—";
    layout.text(`PD: ${pd} mm${rx.purpose ? ` · ${rx.purpose}` : ""}`);
  }
  layout.gap(7);
  if (shop.invoice_terms) layout.text(shop.invoice_terms);
  if (shop.invoice_footer) layout.text(shop.invoice_footer);
  layout.text("Thank you");

  // The initial page was used only for font metrics; render each planned page at its final size.
  for (const page of layout.pages) {
    pdf.addPage([layout.width, thermal ? Math.max(layout.width, page.bottom + layout.margin) : layout.height], "portrait");
    for (const draw of page.draw) draw(pdf);
  }
  pdf.deletePage(1);
  pdf.setPage(1);
  return pdf;
}
