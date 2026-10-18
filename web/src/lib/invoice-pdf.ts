import type { jsPDF } from "jspdf";
import { buildInvoiceModel, type InvoiceModel, type InvoiceMoney } from "../../../shared/invoiceModel";
import type { PaperFormat } from "../../../shared/paper-format";
import type { BrandLogo } from "../../../shared/schemas";
import interTtf from "./fonts/Inter.ttf?inline";
import type { SaleResponse } from "./sales";

const MM = 72 / 25.4;
const MAX_ROLL_HEIGHT = 14400;
const FIVE_BY_SEVEN: [number, number] = [360, 504];
const A4: [number, number] = [595.28, 841.89];
type Colour = [number, number, number];
type Draw = (pdf: jsPDF) => void;
interface Page { draw: Draw[]; bottom: number; }
interface ImageInfo { dataUrl: string; fileType: string; width: number; height: number; }

type PdfRow =
  | { kind: "text"; value: string; size?: number; colour?: Colour; align?: "left" | "center" | "right"; before?: number; after?: number }
  | { kind: "pair"; label: string; value: string; size?: number; colour?: Colour; before?: number; after?: number; topRule?: boolean }
  | { kind: "rule"; before?: number; after?: number }
  | { kind: "gap"; amount: number };

const BLACK: Colour = [10, 10, 11];
const MUTED: Colour = [90, 90, 95];
const RULE: Colour = [210, 210, 212];

export function invoicePdfFilename(invoiceNumber: string): string {
  return `${invoiceNumber.replaceAll("/", "-")}.pdf`;
}

function moneyText(value: InvoiceMoney, withRupee = false): string {
  return withRupee ? value.text : value.text.replaceAll("₹", "");
}

function configuredColour(value: string | null): Colour {
  if (!value || !/^#[0-9a-f]{6}$/iu.test(value)) return BLACK;
  return [1, 3, 5].map((offset) => parseInt(value.slice(offset, offset + 2), 16)) as Colour;
}

function termsText(model: InvoiceModel): string | null {
  return model.terms?.split(/\r?\n/u).slice(0, 5).join("\n") ?? null;
}

function selectedBrandLogos(model: InvoiceModel, brandLogos: readonly BrandLogo[]): BrandLogo[] {
  const byId = new Map(brandLogos.map((logo) => [logo.id, logo]));
  return model.logo_ids.map((id) => byId.get(id)).filter((logo): logo is BrandLogo => Boolean(logo));
}

function totalsRows(model: InvoiceModel, fontSize: number): PdfRow[] {
  const { totals } = model;
  const rows: PdfRow[] = [
    { kind: "pair", label: "Gross", value: moneyText(totals.gross) }
  ];
  if (totals.discount) rows.push({ kind: "pair", label: "Discount", value: moneyText(totals.discount) });
  if (totals.gst) {
    const taxable = totals.gst.groups.length === 1
      ? moneyText(totals.gst.groups[0].taxable)
      : totals.gst.groups.map((group) => `${group.rate_label} ${moneyText(group.taxable)}`).join(" · ");
    rows.push({ kind: "pair", label: "Taxable", value: taxable || moneyText(totals.gross), colour: MUTED });
    for (const group of totals.gst.groups) {
      if (group.cgst && group.sgst) {
        rows.push({ kind: "pair", label: `${group.rate_label} CGST`, value: moneyText(group.cgst), colour: MUTED });
        rows.push({ kind: "pair", label: `${group.rate_label} SGST`, value: moneyText(group.sgst), colour: MUTED });
      } else {
        rows.push({ kind: "pair", label: `${group.rate_label} IGST`, value: moneyText(group.igst ?? group.tax), colour: MUTED });
      }
    }
  }
  if (totals.round_off) rows.push({ kind: "pair", label: "Round-off", value: moneyText(totals.round_off) });
  rows.push({ kind: "pair", label: "Total", value: moneyText(totals.total, true), size: fontSize + 2, topRule: true, before: 4, after: 1 });
  rows.push({ kind: "pair", label: totals.paid_in_full ? "Paid in full" : "Paid", value: moneyText(totals.received, true), before: 2 });
  rows.push({ kind: "pair", label: "Balance due", value: moneyText(totals.balance, true), topRule: true, before: 3, after: 1 });
  return rows;
}

function paymentRows(model: InvoiceModel, fontSize: number): PdfRow[] {
  const rows: PdfRow[] = [{ kind: "text", value: "Payments received", size: fontSize }];
  if (model.payments.lines.length === 0) {
    rows.push({ kind: "text", value: model.payments.empty_label, colour: MUTED, before: 1 });
  } else {
    for (const payment of model.payments.lines) {
      rows.push({ kind: "pair", label: payment.label, value: moneyText(payment.amount, true), colour: MUTED, before: 1 });
    }
  }
  if (model.payments.overflow) {
    rows.push({ kind: "text", value: `+${model.payments.overflow.count} more`, colour: MUTED, align: "right", before: 2 });
  }
  return rows;
}

/** Plan the shared invoice sections, then draw them onto exact-size PDF pages. */
class Layout {
  readonly pages: Page[] = [];
  readonly contentWidth: number;
  private y = 0;
  private page!: Page;

  constructor(
    private readonly pdf: jsPDF,
    readonly width: number,
    readonly height: number,
    readonly margin: number,
    readonly fontSize: number,
    private readonly format: PaperFormat,
    private readonly cancelled: boolean
  ) {
    this.contentWidth = width - margin * 2;
    this.nextPage();
  }

  private nextPage(): void {
    this.page = { draw: [], bottom: this.margin };
    this.pages.push(this.page);
    this.y = this.margin;
    if (this.cancelled) {
      this.page.draw.push((pdf) => {
        pdf.setFont("Inter", "normal").setFontSize(this.format === "THERMAL80" ? 26 : 34).setTextColor(215, 215, 217);
        pdf.text("CANCELLED", this.width / 2, pdf.internal.pageSize.getHeight() / 2, { align: "center", angle: -24 });
      });
    }
  }

  private reserve(amount: number): void {
    if (amount <= 0) return;
    if (this.y > this.margin && this.y + amount > this.height - this.margin) this.nextPage();
  }

  private wrap(value: string, width: number, size: number): string[] {
    if (!value) return [];
    this.pdf.setFont("Inter", "normal").setFontSize(size);
    return this.pdf.splitTextToSize(value, Math.max(1, width)) as string[];
  }

  private lineHeight(size: number): number {
    return size * 1.25;
  }

  private pairColumns(label: string, value: string, width: number, size: number): { left: string[]; right: string[]; valueWidth: number } {
    this.pdf.setFont("Inter", "normal").setFontSize(size);
    const gap = 6;
    const valueWidth = Math.min(width * 0.58, Math.max(width * 0.32, this.pdf.getTextWidth(value)));
    const leftWidth = Math.max(1, width - valueWidth - gap);
    return { left: this.wrap(label, leftWidth, size), right: this.wrap(value, valueWidth, size), valueWidth };
  }

  private rowHeight(row: PdfRow, width: number): number {
    if (row.kind === "gap") return row.amount;
    const before = row.before ?? 0;
    const after = row.after ?? 0;
    if (row.kind === "rule") return before + 1 + after;
    const size = row.size ?? this.fontSize;
    if (row.kind === "text") return before + Math.max(1, this.wrap(row.value, width, size).length) * this.lineHeight(size) + after;
    const columns = this.pairColumns(row.label, row.value, width, size);
    return before + (row.topRule ? 1 : 0) + Math.max(columns.left.length, columns.right.length, 1) * this.lineHeight(size) + after;
  }

  private rowsHeight(rows: readonly PdfRow[], width: number): number {
    return rows.reduce((sum, row) => sum + this.rowHeight(row, width), 0);
  }

  private drawTextLines(value: string, x: number, y: number, width: number, size: number, colour: Colour, align: "left" | "center" | "right" = "left"): number {
    const lines = this.wrap(value, width, size);
    lines.forEach((line, index) => {
      this.page.draw.push((pdf) => {
        pdf.setFont("Inter", "normal").setFontSize(size).setTextColor(...colour);
        const textX = align === "left" ? x : align === "right" ? x + width : x + width / 2;
        pdf.text(line, textX, y + size + index * this.lineHeight(size), { align });
      });
    });
    return Math.max(1, lines.length) * this.lineHeight(size);
  }

  /** Draw rows at an explicit position, returning their planned height. */
  private drawRowsAt(rows: readonly PdfRow[], x: number, width: number, startY: number): number {
    let rowY = startY;
    for (const row of rows) {
      if (row.kind === "gap") {
        rowY += row.amount;
        continue;
      }
      rowY += row.before ?? 0;
      if (row.kind === "rule") {
        const ruleY = rowY + 0.5;
        this.page.draw.push((pdf) => { pdf.setDrawColor(...RULE).setLineWidth(0.5).line(x, ruleY, x + width, ruleY); });
        rowY += 1 + (row.after ?? 0);
        continue;
      }
      if (row.kind === "text") {
        const size = row.size ?? this.fontSize;
        const colour = row.colour ?? BLACK;
        rowY += this.drawTextLines(row.value, x, rowY, width, size, colour, row.align);
        rowY += row.after ?? 0;
        continue;
      }
      const size = row.size ?? this.fontSize;
      const colour = row.colour ?? BLACK;
      const columns = this.pairColumns(row.label, row.value, width, size);
      if (row.topRule) {
        const ruleY = rowY + 0.5;
        this.page.draw.push((pdf) => { pdf.setDrawColor(...BLACK).setLineWidth(0.7).line(x, ruleY, x + width, ruleY); });
        rowY += 1;
      }
      const lines = Math.max(columns.left.length, columns.right.length, 1);
      for (let index = 0; index < lines; index++) {
        const lineY = rowY + index * this.lineHeight(size);
        if (columns.left[index]) this.drawTextLines(columns.left[index], x, lineY, width - columns.valueWidth - 6, size, colour);
        if (columns.right[index]) this.drawTextLines(columns.right[index], x + width - columns.valueWidth, lineY, columns.valueWidth, size, colour, "right");
      }
      rowY += lines * this.lineHeight(size) + (row.after ?? 0);
    }
    return rowY - startY;
  }

  private advance(amount: number): void {
    this.y += amount;
    this.page.bottom = Math.max(this.page.bottom, this.y);
  }

  private appendRows(rows: readonly PdfRow[], x = this.margin, width = this.contentWidth): void {
    const height = this.rowsHeight(rows, width);
    this.reserve(height);
    this.drawRowsAt(rows, x, width, this.y);
    this.advance(height);
  }

  private imageInfo(dataUrl: string): ImageInfo | null {
    try {
      const image = this.pdf.getImageProperties(dataUrl);
      return { dataUrl, fileType: image.fileType, width: image.width, height: image.height };
    } catch {
      return null;
    }
  }

  private fitImage(info: ImageInfo, width: number, height: number): { width: number; height: number } {
    const scale = Math.min(width / info.width, height / info.height);
    return { width: info.width * scale, height: info.height * scale };
  }

  private drawImage(info: ImageInfo, x: number, y: number, width: number, height: number): void {
    const fitted = this.fitImage(info, width, height);
    const imageX = x + (width - fitted.width) / 2;
    const imageY = y + (height - fitted.height) / 2;
    this.page.draw.push((pdf) => { pdf.addImage(info.dataUrl, info.fileType, imageX, imageY, fitted.width, fitted.height); });
  }

  header(model: InvoiceModel): void {
    const header = model.header;
    const accent = configuredColour(model.accent);
    const logo = header.logo_data_url ? this.imageInfo(header.logo_data_url) : null;
    const logoBox = 14 * MM;
    const gap = 9;
    const leftRows: PdfRow[] = [
      { kind: "text", value: header.shop_name, size: 15 },
      ...(header.legal_name && header.legal_name !== header.shop_name ? [{ kind: "text", value: header.legal_name, colour: MUTED } as PdfRow] : []),
      { kind: "text", value: header.address || "—", colour: MUTED },
      ...(header.phone ? [{ kind: "text", value: header.phone, colour: MUTED } as PdfRow] : []),
      ...(model.gstin ? [{ kind: "text", value: `GSTIN: ${model.gstin}`, colour: MUTED } as PdfRow] : [])
    ];
    const rightRows: PdfRow[] = [
      { kind: "text", value: model.title, size: 14, align: "right" },
      ...(header.note ? [{ kind: "text", value: header.note, colour: MUTED, align: "right", before: 4 } as PdfRow] : []),
      { kind: "pair", label: "Invoice no.", value: header.invoice_no, before: 5 },
      { kind: "pair", label: "Date", value: `${header.invoice_date} ${header.invoice_time}` },
      ...(model.delivery_date ? [{ kind: "pair", label: "Delivery", value: model.delivery_date } as PdfRow] : [])
    ];

    if (this.format === "THERMAL80") {
      const shopHeight = (logo ? logoBox + 4 : 0) + this.rowsHeight(leftRows, this.contentWidth);
      const rightHeight = this.rowsHeight(rightRows, this.contentWidth);
      const contentHeight = shopHeight + 8 + rightHeight;
      this.reserve(contentHeight + 9);
      let rowY = this.y;
      if (logo) {
        this.drawImage(logo, this.margin, rowY, this.contentWidth, logoBox);
        rowY += logoBox + 4;
      }
      this.drawRowsAt(leftRows, this.margin, this.contentWidth, rowY);
      rowY += this.rowsHeight(leftRows, this.contentWidth) + 8;
      this.drawRowsAt(rightRows, this.margin, this.contentWidth, rowY);
      rowY += rightHeight;
      this.page.draw.push((pdf) => { pdf.setDrawColor(...accent).setLineWidth(0.8).line(this.margin, rowY + 8, this.width - this.margin, rowY + 8); });
      this.y = rowY + 9;
      this.page.bottom = Math.max(this.page.bottom, this.y);
      return;
    }

    const rightWidth = Math.min(this.contentWidth * 0.46, 205);
    const columnGap = 16;
    const leftWidth = this.contentWidth - rightWidth - columnGap;
    const identityTextWidth = Math.max(1, leftWidth - (logo ? logoBox + gap : 0));
    const identityHeight = Math.max(logo ? logoBox : 0, this.rowsHeight(leftRows, identityTextWidth));
    const rightHeight = this.rowsHeight(rightRows, rightWidth);
    const headerHeight = Math.max(identityHeight, rightHeight) + 9;
    this.reserve(headerHeight);
    const logoX = this.margin;
    if (logo) this.drawImage(logo, logoX, this.y, logoBox, logoBox);
    this.drawRowsAt(leftRows, this.margin + (logo ? logoBox + gap : 0), identityTextWidth, this.y);
    this.drawRowsAt(rightRows, this.margin + leftWidth + columnGap, rightWidth, this.y);
    const ruleY = this.y + headerHeight - 1;
    this.page.draw.push((pdf) => { pdf.setDrawColor(...accent).setLineWidth(0.8).line(this.margin, ruleY, this.width - this.margin, ruleY); });
    this.advance(headerHeight);
  }

  customer(model: InvoiceModel): void {
    const customer = model.customer;
    const leftRows: PdfRow[] = [
      { kind: "text", value: "Bill to", size: 7.5, colour: MUTED },
      { kind: "text", value: customer.name },
      { kind: "text", value: customer.phone }
    ];
    if (customer.alt_phone) leftRows.push({ kind: "text", value: customer.alt_phone });
    if (customer.email) leftRows.push({ kind: "text", value: customer.email });
    if (customer.address) leftRows.push({ kind: "text", value: customer.address, colour: MUTED });
    if (model.remark) {
      leftRows.push({ kind: "text", value: "Remark", size: 7.5, colour: MUTED, before: 4 });
      leftRows.push({ kind: "text", value: model.remark });
    }
    const rightRows: PdfRow[] = model.doctor
      ? [{ kind: "text", value: "Prescribed by", size: 7.5, colour: MUTED, align: "right" }, { kind: "text", value: model.doctor, align: "right" }]
      : [];
    const topGap = 12;
    const padding = 8;
    if (this.format === "THERMAL80") {
      const leftHeight = this.rowsHeight(leftRows, this.contentWidth);
      const rightHeight = this.rowsHeight(rightRows, this.contentWidth);
      const height = topGap + padding + leftHeight + (rightRows.length ? 6 + rightHeight : 0) + padding + 1;
      this.reserve(height);
      let rowY = this.y + topGap + padding;
      this.drawRowsAt(leftRows, this.margin, this.contentWidth, rowY);
      rowY += leftHeight;
      if (rightRows.length) {
        rowY += 6;
        this.drawRowsAt(rightRows, this.margin, this.contentWidth, rowY);
        rowY += rightHeight;
      }
      this.page.draw.push((pdf) => { pdf.setDrawColor(...RULE).setLineWidth(0.5).line(this.margin, rowY + padding, this.width - this.margin, rowY + padding); });
      this.y = rowY + padding + 1;
      this.page.bottom = Math.max(this.page.bottom, this.y);
      return;
    }

    const columnGap = 12;
    const rightWidth = Math.max(this.contentWidth * 0.34, 110);
    const leftWidth = this.contentWidth - rightWidth - columnGap;
    const leftHeight = this.rowsHeight(leftRows, leftWidth);
    const rightHeight = this.rowsHeight(rightRows, rightWidth);
    const height = topGap + padding + Math.max(leftHeight, rightHeight) + padding + 1;
    this.reserve(height);
    const rowY = this.y + topGap + padding;
    this.drawRowsAt(leftRows, this.margin, leftWidth, rowY);
    if (rightRows.length) this.drawRowsAt(rightRows, this.margin + leftWidth + columnGap, rightWidth, rowY);
    const ruleY = rowY + Math.max(leftHeight, rightHeight) + padding;
    this.page.draw.push((pdf) => { pdf.setDrawColor(...RULE).setLineWidth(0.5).line(this.margin, ruleY, this.width - this.margin, ruleY); });
    this.y = ruleY + 1;
    this.page.bottom = Math.max(this.page.bottom, this.y);
  }

  private tableColumns(model: InvoiceModel): number[] {
    const count = model.columns.tax ? 6 : 5;
    const remaining = (1 - 0.05 - 0.42) / (count - 2);
    return [0.05, 0.42, ...Array.from({ length: count - 2 }, () => remaining)];
  }

  private drawTableHeader(model: InvoiceModel): number {
    const labels = ["#", model.columns.item, model.columns.qty, model.columns.rate];
    if (model.columns.tax) labels.push(model.columns.tax);
    labels.push(model.columns.amount);
    const columns = this.tableColumns(model);
    const headerHeight = this.lineHeight(7.5) + 7;
    let x = this.margin;
    labels.forEach((label, index) => {
      const width = this.contentWidth * (columns[index] ?? 0);
      const align = index === 0 || index >= 2 ? "right" : "left";
      this.drawTextLines(label, x + 3, this.y + 4, Math.max(1, width - 6), 7.5, BLACK, align);
      x += width;
    });
    const ruleY = this.y + headerHeight - 1;
    this.page.draw.push((pdf) => { pdf.setDrawColor(...BLACK).setLineWidth(0.7).line(this.margin, ruleY, this.width - this.margin, ruleY); });
    this.advance(headerHeight);
    return headerHeight;
  }

  items(model: InvoiceModel): void {
    const topGap = 12;
    this.reserve(topGap + this.lineHeight(7.5) + 7);
    this.advance(topGap);
    this.drawTableHeader(model);
    const columns = this.tableColumns(model);
    for (const [index, item] of model.items.entries()) {
      const itemWidth = this.contentWidth * columns[1] - 6;
      const itemLines = this.wrap(item.category_main_label, itemWidth, this.fontSize).length
        + (item.lens_muted_label ? this.wrap(item.lens_muted_label, itemWidth, this.fontSize).length : 0);
      const rowHeight = Math.max(1, itemLines) * this.lineHeight(this.fontSize) + 7;
      const previousPage = this.page;
      this.reserve(rowHeight);
      if (previousPage !== this.page) this.drawTableHeader(model);
      const values = [String(index + 1), item.category_main_label, String(item.qty), moneyText(item.rate)];
      if (model.columns.tax) values.push(item.gst_rate ?? "");
      values.push(moneyText(item.amount));
      let x = this.margin;
      const itemStartY = this.y + 3.5;
      const itemColumnLines = [
        this.wrap(item.category_main_label, itemWidth, this.fontSize),
        ...(item.lens_muted_label ? [this.wrap(item.lens_muted_label, itemWidth, this.fontSize)] : [])
      ];
      values.forEach((value, valueIndex) => {
        const width = this.contentWidth * (columns[valueIndex] ?? 0);
        if (valueIndex === 1) {
          let lineY = itemStartY;
          for (const lines of itemColumnLines) {
            this.drawTextLines(lines.join("\n"), x + 3, lineY, Math.max(1, width - 6), this.fontSize, lines === itemColumnLines[0] ? BLACK : MUTED);
            lineY += lines.length * this.lineHeight(this.fontSize);
          }
        } else {
          const align = valueIndex === 0 || valueIndex >= 2 ? "right" : "left";
          this.drawTextLines(value, x + 3, itemStartY, Math.max(1, width - 6), this.fontSize, BLACK, align);
        }
        x += width;
      });
      const ruleY = this.y + rowHeight - 1;
      this.page.draw.push((pdf) => { pdf.setDrawColor(...RULE).setLineWidth(0.4).line(this.margin, ruleY, this.width - this.margin, ruleY); });
      this.advance(rowHeight);
    }
  }

  prescription(model: InvoiceModel): void {
    const prescription = model.prescription;
    if (!prescription) return;
    const titleHeight = this.lineHeight(this.fontSize) + 5;
    const gridRowHeight = this.lineHeight(this.fontSize);
    const lowerRows: PdfRow[] = [];
    if (prescription.pd_text) lowerRows.push({ kind: "text", value: `${prescription.pd_text}${prescription.purpose ? ` · ${prescription.purpose}` : ""}`, colour: MUTED, before: 5 });
    else if (prescription.purpose) lowerRows.push({ kind: "text", value: prescription.purpose, colour: MUTED, before: 5 });
    if (prescription.vision) lowerRows.push({ kind: "text", value: `VA: R ${prescription.vision.right ?? "—"} · L ${prescription.vision.left ?? "—"}`, colour: MUTED, before: 5 });
    if (prescription.notes) lowerRows.push({ kind: "text", value: prescription.notes, colour: MUTED, before: 5 });
    const height = 12 + titleHeight + gridRowHeight * 3 + this.rowsHeight(lowerRows, this.contentWidth);
    this.reserve(height);
    this.advance(12);
    this.appendRows([{ kind: "text", value: "Prescription", size: this.fontSize }]);
    const columns = [20, ...Array.from({ length: 4 }, () => (this.contentWidth - 20) / 4)];
    const grid = [
      ["", "SPH", "CYL", "AXIS", "ADD"],
      ...prescription.rows.map((row) => [row.eye, row.sph ?? "—", row.cyl ?? "—", row.axis ?? "—", row.add ?? "—"])
    ];
    let gridY = this.y;
    for (const row of grid) {
      let x = this.margin;
      row.forEach((value, index) => {
        const width = columns[index];
        this.drawTextLines(value, x, gridY, width, this.fontSize, BLACK, "center");
        x += width;
      });
      gridY += gridRowHeight;
    }
    this.y = gridY;
    this.page.bottom = Math.max(this.page.bottom, this.y);
    this.appendRows(lowerRows);
  }

  private brandEntries(logos: readonly BrandLogo[]): Array<{ logo: BrandLogo; image: ImageInfo }> {
    return logos.flatMap((logo) => {
      const image = this.imageInfo(logo.data_url);
      return image ? [{ logo, image }] : [];
    });
  }

  private brandStripHeight(logos: readonly BrandLogo[]): number {
    const entries = this.brandEntries(logos);
    if (!entries.length) return 0;
    const top = this.format === "5X7" ? 4 : 12;
    const padding = this.format === "5X7" ? 4 : 8;
    return top + 1 + padding + 9 * MM + padding;
  }

  private drawBrandStrip(logos: readonly BrandLogo[]): void {
    const entries = this.brandEntries(logos);
    if (!entries.length) return;
    const top = this.format === "5X7" ? 4 : 12;
    const padding = this.format === "5X7" ? 4 : 8;
    this.advance(top);
    const ruleY = this.y + 0.5;
    this.page.draw.push((pdf) => { pdf.setDrawColor(...RULE).setLineWidth(0.5).line(this.margin, ruleY, this.width - this.margin, ruleY); });
    this.advance(padding + 1);
    const box = 9 * MM;
    const gap = 5 * MM;
    const total = entries.length * box + (entries.length - 1) * gap;
    let x = this.margin + Math.max(0, (this.contentWidth - total) / 2);
    for (const entry of entries) {
      this.drawImage(entry.image, x, this.y, box, box);
      x += box + gap;
    }
    this.advance(box + padding);
  }

  private footerRows(model: InvoiceModel): PdfRow[] {
    return [
      { kind: "text", value: `Billed by ${model.billed_by ?? "Unknown"}`, align: "center" },
      ...(model.footer ? [{ kind: "text", value: model.footer, align: "center", before: 0 } as PdfRow] : []),
      { kind: "text", value: "Thank you", align: "center", size: this.fontSize, before: 5 }
    ];
  }

  private footerHeight(model: InvoiceModel): number {
    const top = this.format === "5X7" ? 5 : 10;
    const padding = this.format === "5X7" ? 4 : 8;
    return top + 1 + padding + this.rowsHeight(this.footerRows(model), this.contentWidth);
  }

  closing(model: InvoiceModel, logos: readonly BrandLogo[]): void {
    const terms = termsText(model);
    const termRows: PdfRow[] = terms
      ? [{ kind: "text", value: "Terms", size: this.fontSize }, { kind: "text", value: terms, before: 2 }]
      : [];
    const rightRows = [...totalsRows(model, this.fontSize), { kind: "gap", amount: this.format === "5X7" ? 5 : 10 } as PdfRow, ...paymentRows(model, this.fontSize)];
    const rightWidth = this.format === "THERMAL80" ? this.contentWidth : Math.min(this.contentWidth * 0.55, 205);
    const leftWidth = this.format === "THERMAL80" ? this.contentWidth : Math.max(1, this.contentWidth - rightWidth - 12 * MM);
    const termHeight = this.rowsHeight(termRows, leftWidth);
    const rightHeight = this.rowsHeight(rightRows, rightWidth);
    const columnsHeight = this.format === "THERMAL80"
      ? termHeight + (termRows.length && rightRows.length ? 10 : 0) + rightHeight
      : Math.max(termHeight, rightHeight);
    const blockMargin = this.format === "5X7" ? 5 : 13;
    const blockHeight = blockMargin + columnsHeight + (this.format === "THERMAL80" ? 0 : this.brandStripHeight(logos)) + this.footerHeight(model);
    this.reserve(blockHeight);
    this.advance(blockMargin);
    const top = this.y;
    if (this.format === "THERMAL80") {
      this.drawRowsAt(termRows, this.margin, this.contentWidth, this.y);
      this.advance(termHeight);
      if (termRows.length && rightRows.length) this.advance(10);
      this.drawRowsAt(rightRows, this.margin, this.contentWidth, this.y);
      this.advance(rightHeight);
    } else {
      this.drawRowsAt(termRows, this.margin, leftWidth, this.y);
      this.drawRowsAt(rightRows, this.margin + leftWidth + 12 * MM, rightWidth, this.y);
      this.y = top + columnsHeight;
      this.page.bottom = Math.max(this.page.bottom, this.y);
    }
    if (this.format !== "THERMAL80") this.drawBrandStrip(logos);
    const footerRows = this.footerRows(model);
    const footerTop = this.format === "5X7" ? 5 : 10;
    const footerPadding = this.format === "5X7" ? 4 : 8;
    this.advance(footerTop);
    const footerRuleY = this.y + 0.5;
    this.page.draw.push((pdf) => { pdf.setDrawColor(...BLACK).setLineWidth(0.5).line(this.margin, footerRuleY, this.width - this.margin, footerRuleY); });
    this.advance(footerPadding + 1);
    this.drawRowsAt(footerRows, this.margin, this.contentWidth, this.y);
    this.advance(this.rowsHeight(footerRows, this.contentWidth));
  }
}

function dimensionsFor(format: PaperFormat): [number, number] {
  if (format === "5X7") return FIVE_BY_SEVEN;
  if (format === "A4") return A4;
  return [80 * MM, MAX_ROLL_HEIGHT];
}

/** Browser-only vector PDF. All content is built from the saved invoice model. */
export async function buildInvoicePdf(sale: SaleResponse, brandLogos: readonly BrandLogo[] = []): Promise<jsPDF> {
  const { jsPDF: Pdf } = await import("jspdf");
  const model = buildInvoiceModel(sale, sale.payments);
  const dimensions = dimensionsFor(model.paper_format);
  const pdf = new Pdf({ unit: "pt", format: dimensions, orientation: "portrait", putOnlyUsedFonts: true, compress: false });
  pdf.addFileToVFS("Inter.ttf", interTtf.slice(interTtf.indexOf(",") + 1));
  pdf.addFont("Inter.ttf", "Inter", "normal");
  pdf.setFont("Inter", "normal");
  pdf.setProperties({ title: `${model.title} ${model.header.invoice_no}`, author: model.header.shop_name });

   const margin = model.paper_format === "THERMAL80" ? 4 * MM : model.paper_format === "5X7" ? 5 * MM : 12 * MM;
  const layout = new Layout(pdf, dimensions[0], dimensions[1], margin, model.paper_format === "5X7" ? 7.5 : 8.5, model.paper_format, model.cancelled);
  layout.header(model);
  layout.customer(model);
  layout.items(model);
  layout.prescription(model);
  layout.closing(model, selectedBrandLogos(model, brandLogos));

  for (const page of layout.pages) {
    const pageHeight = model.paper_format === "THERMAL80"
      ? Math.max(dimensions[0], page.bottom + margin)
      : dimensions[1];
    pdf.addPage([dimensions[0], pageHeight], "portrait");
    for (const draw of page.draw) draw(pdf);
  }
  pdf.deletePage(1);
  pdf.setPage(1);
  return pdf;
}
