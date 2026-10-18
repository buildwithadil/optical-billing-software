import { describe, expect, test, vi } from "vitest";
import type { jsPDF } from "jspdf";
import type { PaperFormat } from "../../../shared/paper-format";
import { buildInvoicePdf, invoicePdfFilename } from "./invoice-pdf";
import type { SaleResponse } from "./sales";

// Vitest stubs asset URLs; supply the actual bundled font to exercise real PDF embedding.
vi.mock("./fonts/Inter.ttf?inline", async () => {
  // Node is a test-runtime builtin, not a dependency of the browser project.
  const nodeFsModule = "node:fs/promises";
  const { readFile } = await import(/* @vite-ignore */ nodeFsModule) as {
    readFile(path: URL): Promise<{ toString(encoding: "base64"): string }>;
  };
  const font = await readFile(new URL("./fonts/Inter.ttf", import.meta.url));
  return { default: `data:font/ttf;base64,${font.toString("base64")}` };
});

function snapshot(gst: boolean, paperFormat: PaperFormat = "5X7"): SaleResponse {
  return {
    id: "sale", shop_id: "shop", customer_id: "customer", prescription_id: null,
    fy: "26-27", seq: 1, invoice_no: "SHOP/26-27/0001", status: "active",
    subtotal_paise: 100000, discount_paise: 0, taxable_paise: 100000,
    cgst_paise: 9000, sgst_paise: 9000, igst_paise: 0, round_off_paise: 0,
    total_paise: gst ? 118000 : 100000, gst_applied: gst, tax_inclusive: false,
    shop_snapshot: {
      id: "shop", name: "Snapshot Optics", legal_name: null, address: "Saved shop address",
      city: null, state: null, state_code: "27", pincode: null, phone: null, email: null,
      gstin: "27ABCDE1234F1Z5", tax_inclusive: false, upi_vpa: null, upi_payee_name: null,
      invoice_prefix: "SHOP", invoice_format: "{PREFIX}/{FY}/{SEQ4}", logo_data_url: null,
      invoice_accent: null, invoice_header: null, invoice_footer: null, invoice_terms: null,
      paper_format: paperFormat, billed_by: "Snapshot Staff"
    },
    customer_snapshot: {
      id: "customer", name: "Snapshot Customer", phone: "9876543210", alt_phone: null,
      email: null, address: null, state_code: "27", dob: null, notes: null
    },
    notes: null, created_by: "staff", created_at: "2026-10-19T10:00:00.000Z",
    cancelled_by: null, cancelled_at: null, cancel_reason: null,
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

describe("snapshot vector invoice PDF", () => {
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
    expect(pdfText(pdf)).toContain("₹1,000.00");
  });

  test("includes GST breakup only when applied and always excludes legacy HSN", async () => {
    const gst = await buildInvoicePdf(snapshot(true));
    const gstText = pdfText(gst);
    expect(gstText).toContain("Tax Invoice");
    expect(gstText).toContain("GSTIN: 27ABCDE1234F1Z5");
    expect(gstText).toContain("Taxable value");
    expect(gstText).toContain("CGST");
    expect(gstText).toContain("SGST");
    expect(gstText).not.toContain("IGST");
    expect(gstText).not.toMatch(/HSN/iu);

    // A stored GSTIN, rates, and tax values must not enable tax on a non-GST sale.
    const nonGst = pdfText(await buildInvoicePdf(snapshot(false)));
    expect(nonGst).toContain("Invoice");
    expect(nonGst).toContain("No payments recorded.");
    expect(nonGst).not.toContain("Prescription");
    expect(nonGst).not.toMatch(/GST|Taxable|\bTax\b|HSN/iu);
    expect(nonGst).not.toContain("27ABCDE1234F1Z5");
  });

  test("uses IGST for interstate snapshots", async () => {
    const sale = snapshot(true);
    sale.customer_snapshot.state_code = "29";
    sale.igst_paise = 18000;
    sale.cgst_paise = 0;
    sale.sgst_paise = 0;
    const text = pdfText(await buildInvoicePdf(sale));
    expect(text).toContain("IGST");
    expect(text).not.toMatch(/CGST|SGST/u);
  });

  test("embeds Inter with rupee support and preserves snapshot billing, payments, balance and prescription", async () => {
    const sale = snapshot(false, "A4");
    sale.items[0].name = "Legacy item name";
    sale.items[0].lens_name = "Scalar lens label";
    sale.total_paise = 123456;
    sale.paid_paise = 50000;
    sale.balance_paise = 73456;
    sale.shop_snapshot.invoice_terms = "Saved terms";
    sale.shop_snapshot.invoice_footer = "Saved footer";
    sale.payments = [
      { id: "payment", sale_id: "sale", kind: "advance", method: "upi", amount_paise: 60000, upi_ref: "9876", note: null, received_by: "staff", received_at: sale.created_at },
      { id: "refund", sale_id: "sale", kind: "refund", method: "cash", amount_paise: 10000, upi_ref: null, note: null, received_by: "staff", received_at: sale.created_at }
    ];
    sale.prescription = {
      id: "rx", customer_id: "customer", rx_date: "2026-10-19", r_sph: -1.25, r_cyl: -0.5, r_axis: 90, r_add: 1,
      l_sph: 1.25, l_cyl: 0, l_axis: null, l_add: 1, pd_total: null, r_pd: 31, l_pd: 32,
      r_prism: null, r_base: null, l_prism: null, l_base: null, r_va: null, l_va: null, purpose: "Reading", doctor_name: null, notes: null
    };
    const original = JSON.stringify(sale);
    const pdf = await buildInvoicePdf(sale);
    const text = pdfText(pdf);
    for (const expected of ["Snapshot Optics", "Billed by: Snapshot Staff", "Snapshot Customer", "9876543210", "Lens", "Legacy item name", "Lens name: Scalar lens label", "₹1,234.56", "Payments received", "advance", "UPI", "UTR 9876", "refund", "− ₹100.00", "Paid", "₹500.00", "Balance due", "₹734.56", "Prescription", "SPH", "CYL", "AXIS", "ADD", "+1.25", "PD: 31 / 32 mm · Reading", "Saved terms", "Saved footer", "Thank you"]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toMatch(/HSN/iu);
    expect(pdf.output()).toContain("/FontFile2");
    expect(pdf.output()).toContain("/ToUnicode");
    expect(pdf.getFont().fontName).toBe("Inter");
    expect(JSON.stringify(sale)).toBe(original);
  });

  test.each(["5X7", "A4"] as const)("paginates long %s invoices and marks every cancelled page", async (format) => {
    const sale = snapshot(true, format);
    sale.status = "cancelled";
    sale.payment_status = "Cancelled";
    sale.items = Array.from({ length: 60 }, (_, index) => ({
      ...sale.items[0], id: `item-${index}`, category_name: `Category ${index + 1}`, name: `Category ${index + 1}`
    }));
    const pdf = await buildInvoicePdf(sale);
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
    const text = pdfText(pdf);
    expect(text).toContain("Category 60");
    expect(text).toContain("Thank you");
    expect(text.match(/CANCELLED/gu)).toHaveLength(pdf.getNumberOfPages());
    expect(text).not.toMatch(/HSN/iu);
    for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
      pdf.setPage(page);
      expect(pdf.internal.pageSize.getWidth()).toBe(format === "5X7" ? 360 : 595.28);
      expect(pdf.internal.pageSize.getHeight()).toBe(format === "5X7" ? 504 : 841.89);
    }
  });

  test("grows a thermal roll with its content while retaining the exact 80mm width", async () => {
    const sale = snapshot(false, "THERMAL80");
    const short = await buildInvoicePdf(sale);
    sale.items = Array.from({ length: 30 }, (_, index) => ({ ...sale.items[0], id: `item-${index}` }));
    const long = await buildInvoicePdf(sale);
    expect(long.getNumberOfPages()).toBe(1);
    expect(long.internal.pageSize.getWidth()).toBeCloseTo(80 * 72 / 25.4, 8);
    expect(long.internal.pageSize.getHeight()).toBeGreaterThan(short.internal.pageSize.getHeight());
    expect(pdfText(long)).toContain("Thank you");
  });

  test("uses the invoice number as filename with every slash replaced", () => {
    expect(invoicePdfFilename("SHOP/26-27/0001")).toBe("SHOP-26-27-0001.pdf");
  });
});
