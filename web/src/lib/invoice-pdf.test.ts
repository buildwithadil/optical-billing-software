import { describe, expect, test, vi } from "vitest";
import type { jsPDF } from "jspdf";
import type { PaperFormat } from "../../../shared/paper-format";
import type { BrandLogo } from "../../../shared/schemas";
import { buildInvoicePdf, invoicePdfFilename } from "./invoice-pdf";
import type { SaleResponse } from "./sales";

// Vitest stubs asset URLs; supply the actual bundled font to exercise real PDF embedding.
vi.mock("./fonts/Inter.ttf?inline", async () => {
  const nodeFsModule = "node:fs/promises";
  const { readFile } = await import(/* @vite-ignore */ nodeFsModule) as {
    readFile(path: URL): Promise<{ toString(encoding: "base64"): string }>;
  };
  const font = await readFile(new URL("./fonts/Inter.ttf", import.meta.url));
  return { default: `data:font/ttf;base64,${font.toString("base64")}` };
});

const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function snapshot(gst: boolean, paperFormat: PaperFormat = "5X7"): SaleResponse {
  return {
    id: "sale", shop_id: "shop", customer_id: "customer", prescription_id: null,
    fy: "26-27", seq: 1, invoice_no: "SHOP/26-27/0001", status: "active",
    subtotal_paise: 100000, discount_paise: 0, taxable_paise: 100000,
    cgst_paise: 9000, sgst_paise: 9000, igst_paise: 0, round_off_paise: 0,
    total_paise: gst ? 118000 : 100000, gst_applied: gst, tax_inclusive: false,
    shop_snapshot: {
      id: "shop", name: "Snapshot Optics", legal_name: "Snapshot Optics LLP", address: "Saved shop address",
      city: "Mumbai", state: "Maharashtra", state_code: "27", pincode: "400001", phone: "9876543210", email: "saved@example.test",
      gstin: "27ABCDE1234F1Z5", tax_inclusive: false, upi_vpa: null, upi_payee_name: null,
      invoice_prefix: "SHOP", invoice_format: "{PREFIX}/{FY}/{SEQ4}", logo_data_url: null,
      invoice_accent: "#2563eb", invoice_header: "Saved header", invoice_footer: "Saved footer", invoice_terms: "Saved terms",
      paper_format: paperFormat, billed_by: "Snapshot Staff"
    },
    customer_snapshot: {
      id: "customer", name: "Snapshot Customer", phone: "9876543210", alt_phone: "8123456789",
      email: "customer@example.test", address: "Saved customer address", state_code: "27", dob: null, notes: null
    },
    notes: "Saved remark", created_by: "staff", created_at: "2026-10-19T10:00:00.000Z",
    delivery_date: "2026-10-25", logo_ids: [], cancelled_by: null, cancelled_at: null, cancel_reason: null,
    paid_paise: 0, balance_paise: gst ? 118000 : 100000, payment_status: "Due",
    items: [{
      id: "item", sale_id: "sale", sort_order: 0, category_id: null, product_id: null,
      category_name: "Lens", name: "Lens", details_json: '{"lens_name":"Snapshot lens","HSN":"LEGACY-HSN-123"}',
      qty: 1, unit_price_paise: 100000, gross_paise: 100000, discount_paise: 0,
      gst_rate_bp: 1800, taxable_paise: 100000, tax_paise: 18000, line_total_paise: gst ? 118000 : 100000
    }],
    payments: [], prescription: null
  };
}

function brandLogos(count: number): BrandLogo[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `brand-${index + 1}`,
    name: `Brand ${index + 1}`,
    data_url: image,
    sort_order: index,
    active: true,
    created_at: "2026-10-19T00:00:00.000Z"
  }));
}

/** Decode actual uncompressed PDF text through the embedded font's ToUnicode CMap. */
function pdfText(pdf: jsPDF): string {
  const output = pdf.output();
  const unicode = new Map<string, string>();
  for (const cmap of output.matchAll(/beginbfchar([\s\S]*?)endbfchar/gu)) {
    for (const entry of cmap[1].matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/giu)) {
      const units = entry[2].match(/.{4}/gu) ?? [];
      unicode.set(entry[1].toLowerCase().padStart(4, "0"), String.fromCharCode(...units.map((unit) => parseInt(unit, 16))));
    }
  }
  return [...output.matchAll(/<([\da-f]+)>\s*Tj/giu)].map((entry) =>
    (entry[1].match(/.{4}/gu) ?? []).map((glyph) => unicode.get(glyph.toLowerCase()) ?? "�").join("")
  ).join("\n");
}

describe("shared-model vector invoice PDF", () => {
  test.each([
    ["5X7", false], ["5X7", true], ["A4", false], ["A4", true], ["THERMAL80", false], ["THERMAL80", true]
  ] as const)("uses the exact %s paper dimensions and one page for a short invoice (GST %s)", async (format, gst) => {
    const pdf = await buildInvoicePdf(snapshot(gst, format));
    expect(pdf.getNumberOfPages()).toBe(1);
    expect([...pdf.output().matchAll(/\/Type \/Page\b/gu)]).toHaveLength(1);
    const size = pdf.internal.pageSize;
    if (format === "5X7") {
      expect(size.getWidth()).toBe(360);
      expect(size.getHeight()).toBe(504);
    } else if (format === "A4") {
      expect(size.getWidth()).toBeCloseTo(595.28, 2);
      expect(size.getHeight()).toBeCloseTo(841.89, 2);
    } else {
      expect(size.getWidth()).toBeCloseTo(80 * 72 / 25.4, 8);
      expect(size.getHeight()).toBeGreaterThan(size.getWidth());
      expect(size.getHeight()).toBeLessThan(14400);
    }
    expect(pdfText(pdf)).toContain(gst ? "₹1,180.00" : "₹1,000.00");
  });

  test("uses model GST conditions and never prints legacy HSN details", async () => {
    const gst = await buildInvoicePdf(snapshot(true));
    const gstText = pdfText(gst);
    expect(gstText).toContain("Tax Invoice");
    expect(gstText).toContain("GSTIN: 27ABCDE1234F1Z5");
    expect(gstText).toContain("GST %");
    expect(gstText).toContain("Taxable");
    expect(gstText).toContain("18% CGST");
    expect(gstText).toContain("18% SGST");
    expect(gstText).not.toMatch(/HSN/iu);

    const nonGst = pdfText(await buildInvoicePdf(snapshot(false)));
    expect(nonGst).toContain("Invoice");
    expect(nonGst).not.toMatch(/GST|Taxable|HSN/iu);
    expect(nonGst).not.toContain("27ABCDE1234F1Z5");
  });

  test("renders the HTML model order, saved conditional fields, payments, and Inter rupee glyph", async () => {
    const sale = snapshot(false, "A4");
    sale.shop_snapshot.logo_data_url = image;
    sale.items[0].name = "Legacy item name";
    sale.items[0].lens_name = "Scalar lens label";
    sale.total_paise = 123456;
    sale.paid_paise = 50000;
    sale.balance_paise = 73456;
    sale.payments = [
      { id: "payment", sale_id: "sale", kind: "advance", method: "upi", amount_paise: 60000, upi_ref: "9876", note: null, received_by: "staff", received_at: sale.created_at },
      { id: "refund", sale_id: "sale", kind: "refund", method: "cash", amount_paise: 10000, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at },
      { id: "payment-3", sale_id: "sale", kind: "balance", method: "cash", amount_paise: 1000, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at },
      { id: "payment-4", sale_id: "sale", kind: "balance", method: "cash", amount_paise: 1000, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at },
      { id: "payment-5", sale_id: "sale", kind: "balance", method: "cash", amount_paise: 1000, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at },
      { id: "payment-6", sale_id: "sale", kind: "balance", method: "cash", amount_paise: 1000, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at }
    ];
    sale.prescription = {
      id: "rx", customer_id: "customer", rx_date: "2026-10-19", r_sph: -1.25, r_cyl: -0.5, r_axis: 90, r_add: 1,
      l_sph: 1.25, l_cyl: 0, l_axis: null, l_add: 1, pd_total: null, r_pd: 31, l_pd: 32,
      r_prism: null, r_base: null, l_prism: null, l_base: null, r_va: "6/6", l_va: "6/9", purpose: "Reading", doctor_name: "Dr Rao", notes: "Saved Rx note"
    };
    const pdf = await buildInvoicePdf(sale);
    const text = pdfText(pdf);
    for (const expected of [
      "Snapshot Optics", "Snapshot Optics LLP", "Saved shop address", "Invoice", "Invoice no.", "19/10/2026 15:30", "Delivery", "25/10/2026",
      "Bill to", "Snapshot Customer", "8123456789", "customer@example.test", "Saved customer address", "Remark", "Saved remark", "Prescribed by", "Dr Rao",
       "Lens", "Legacy item name · Scalar lens label", "₹1,234.56", "Payments received", "advance", "UPI", "UTR", "9876", "refund", "− 100.00", "+2 more",
       "Paid", "540.00", "Balance due", "₹694.56", "Prescription", "SPH", "CYL", "AXIS", "ADD", "+1.25", "PD: 31 / 32 mm · Reading", "VA: R 6/6 · L 6/9",
       "Saved Rx note", "Terms", "Saved terms", "Billed by Snapshot Staff"
     ]) expect(text).toContain(expected);
     expect(text).not.toContain("Thank you");
    expect(text).not.toMatch(/HSN/iu);
    expect(pdf.output()).toContain("/FontFile2");
    expect(pdf.output()).toContain("/ToUnicode");
    expect(pdf.getFont().fontName).toBe("Inter");
  });

  test("keeps a paid invoice labelled Paid in full from the model", async () => {
    const sale = snapshot(false);
    sale.payments = [{ id: "payment", sale_id: "sale", kind: "full", method: "cash", amount_paise: sale.total_paise, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at }];
    expect(pdfText(await buildInvoicePdf(sale))).toContain("Paid in full");
  });

  test("passes the shop logo and selected brand assets, with no brand strip on thermal", async () => {
    const logos = brandLogos(7);
    const sale = snapshot(false, "A4");
    sale.shop_snapshot.logo_data_url = image;
    sale.logo_ids = logos.map((logo) => logo.id);
    const pdf = await buildInvoicePdf(sale, logos);
    expect(pdf.getNumberOfPages()).toBe(1);
    expect([...pdf.output().matchAll(/\/I\d+ Do\b/gu)]).toHaveLength(8);

    sale.shop_snapshot.paper_format = "THERMAL80";
    const thermal = await buildInvoicePdf(sale, logos);
    expect([...thermal.output().matchAll(/\/I\d+ Do\b/gu)]).toHaveLength(1);
  });

  test("keeps totals and logos on the last page and marks every cancelled 5X7 page", async () => {
    const format = "5X7" as const;
    const sale = snapshot(true, format);
    const logos = brandLogos(7);
    sale.logo_ids = logos.map((logo) => logo.id);
    sale.shop_snapshot.logo_data_url = image;
    sale.status = "cancelled";
    sale.items = Array.from({ length: 10 }, (_, index) => ({
      ...sale.items[0], id: `item-${index}`, category_name: `Category ${index + 1}`, name: `Category ${index + 1}`
    }));
    const pdf = await buildInvoicePdf(sale, logos);
    expect(pdf.getNumberOfPages()).toBe(2);
    const text = pdfText(pdf);
    expect(text).toContain("Category 10");
    expect(text).toContain("Total");
    expect([...pdf.output().matchAll(/\/I\d+ Do\b/gu)]).toHaveLength(8);
    expect(text.match(/CANCELLED/gu)).toHaveLength(pdf.getNumberOfPages());
    expect(text).not.toMatch(/HSN/iu);
    for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
      pdf.setPage(page);
      expect(pdf.internal.pageSize.getWidth()).toBe(360);
      expect(pdf.internal.pageSize.getHeight()).toBe(504);
    }
  });

  test("fits a typical 5X7 bill with Rx and seven brand logos on one page", async () => {
    const sale = snapshot(false, "5X7");
    const logos = brandLogos(7);
    sale.shop_snapshot.logo_data_url = image;
    sale.logo_ids = logos.map((logo) => logo.id);
    sale.shop_snapshot.legal_name = null;
    sale.shop_snapshot.city = null;
    sale.shop_snapshot.state = null;
    sale.shop_snapshot.pincode = null;
    sale.shop_snapshot.phone = null;
    sale.shop_snapshot.invoice_header = null;
    sale.shop_snapshot.invoice_footer = null;
    sale.shop_snapshot.invoice_terms = null;
    sale.customer_snapshot.alt_phone = null;
    sale.customer_snapshot.email = null;
    sale.customer_snapshot.address = null;
    sale.notes = null;
    sale.delivery_date = null;
    sale.items = Array.from({ length: 2 }, (_, index) => ({ ...sale.items[0], id: `item-${index}`, details_json: null, category_name: `Category ${index + 1}`, name: `Category ${index + 1}` }));
    sale.prescription = {
      id: "rx", customer_id: "customer", rx_date: "2026-10-19", r_sph: -1, r_cyl: 0, r_axis: null, r_add: 0,
      l_sph: 1, l_cyl: 0, l_axis: null, l_add: 0, pd_total: 63, r_pd: null, l_pd: null,
      r_prism: null, r_base: null, l_prism: null, l_base: null, r_va: null, l_va: null, purpose: "Distance", doctor_name: null, notes: null
    };
    const pdf = await buildInvoicePdf(sale, logos);
    expect(pdf.getNumberOfPages()).toBe(1);
  });

  test("keeps thermal invoices on one growing 80mm roll", async () => {
    const sale = snapshot(false, "THERMAL80");
    const short = await buildInvoicePdf(sale);
    sale.items = Array.from({ length: 30 }, (_, index) => ({ ...sale.items[0], id: `item-${index}`, details_json: null }));
    const long = await buildInvoicePdf(sale);
    expect(long.getNumberOfPages()).toBe(1);
    expect(long.internal.pageSize.getWidth()).toBeCloseTo(80 * 72 / 25.4, 8);
    expect(long.internal.pageSize.getHeight()).toBeGreaterThan(short.internal.pageSize.getHeight());
     expect(pdfText(long)).not.toContain("Thank you");
  });

  test("uses the invoice number as filename with every slash replaced", () => {
    expect(invoicePdfFilename("SHOP/26-27/0001")).toBe("SHOP-26-27-0001.pdf");
  });
});
