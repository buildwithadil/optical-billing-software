import { describe, expect, test } from "vitest";
import {
  buildInvoiceModel,
  type InvoiceItemSnapshot,
  type InvoicePaymentSnapshot,
  type InvoicePrescriptionSnapshot,
  type InvoiceSaleSnapshot
} from "./invoiceModel";

const shop = {
  name: "Snapshot Optics",
  legal_name: "Snapshot Optics LLP",
  address: "1 Saved Street",
  city: "Mumbai",
  state: "Maharashtra",
  state_code: "27",
  pincode: "400001",
  phone: "9876543210",
  phone2: "7447443049",
  email: "saved@example.test",
  gstin: "27ABCDE1234F1Z5",
  invoice_header: "Saved header",
  invoice_footer: "Saved footer",
  invoice_terms: "Saved terms",
  logo_data_url: null,
  billed_by: "Saved Staff"
};

const customer = {
  name: "Asha Rao",
  phone: "9876543210",
  alt_phone: null,
  email: null,
  address: "Saved customer address",
  state_code: "27"
};

function item(index = 0): InvoiceItemSnapshot {
  return {
    id: `item-${index}`,
    category_name: "Lens",
    name: "Lens",
    details_json: JSON.stringify({ lens_name: "Blue cut" }),
    qty: 1,
    unit_price_paise: 10000,
    gross_paise: 10000,
    discount_paise: 0,
    gst_rate_bp: 1800,
    taxable_paise: 10000,
    tax_paise: 1800,
    line_total_paise: 11800
  };
}

function makeSale(): InvoiceSaleSnapshot {
  return {
    invoice_no: "SHOP/26-27/0001",
    status: "active",
    subtotal_paise: 10000,
    discount_paise: 0,
    taxable_paise: 10000,
    cgst_paise: 900,
    sgst_paise: 900,
    igst_paise: 0,
    round_off_paise: 0,
    total_paise: 11800,
    gst_applied: true,
    shop_snapshot: shop,
    customer_snapshot: customer,
    items: [item()],
    prescription: null,
    notes: null,
    created_at: "2026-10-19T10:00:00.000Z",
    delivery_date: "2026-10-25",
    logo_ids: ["logo-saved"]
  };
}

function payment(index: number, amount = 11800): InvoicePaymentSnapshot {
  return {
    id: `payment-${index}`,
    kind: "advance",
    method: "upi",
    amount_paise: amount,
    upi_ref: "9876",
    note: null,
    received_by: "Saved Staff",
    received_at: "2026-10-19T10:00:00.000Z"
  };
}

describe("buildInvoiceModel", () => {
  test("uses resolved immutable image bytes and retains legacy cached invoice fallback", () => {
    const sale = { ...makeSale(), shop_snapshot: { ...shop, logo_data_url: "data:image/png;base64,bGVnYWN5", logo_asset_id: "saved-asset" } };
    expect(buildInvoiceModel(sale, []).header.logo_data_url).toBe(sale.shop_snapshot.logo_data_url);
    expect(buildInvoiceModel({ ...sale, shop_logo_data_url: "data:image/png;base64,c2F2ZWQ=" }, []).header.logo_data_url).toBe("data:image/png;base64,c2F2ZWQ=");
    expect(buildInvoiceModel({ ...sale, shop_logo_data_url: null }, []).header.logo_data_url).toBeNull();
  });

  test("keeps GST title, GSTIN, tax column, and rate groups conditional on the saved flag", () => {
    const model = buildInvoiceModel(makeSale(), [payment(0)]);

    expect(model.title).toBe("Tax Invoice");
    expect(model.header.phone).toBe("9876543210, 7447443049");
    expect(model.paper_format).toBe("5X7");
    expect(model.gstin).toBe("27ABCDE1234F1Z5");
    expect(model.columns.tax).toBe("GST %");
    expect(model.items[0]?.gst_rate).toBe("18%");
    expect(model.items[0]?.tax?.paise).toBe(1800);
    expect(model.items[0]?.lens_muted_label).toBe("Blue cut");
    expect(model.totals.gst?.groups).toEqual([expect.objectContaining({ rate_bp: 1800, rate_label: "18%", taxable: { paise: 10000, text: "₹100.00" }, tax: { paise: 1800, text: "₹18.00" } })]);
    expect(model.totals.gst?.groups[0]?.cgst?.paise).toBe(900);
    expect(model.totals.gst?.groups[0]?.sgst?.paise).toBe(900);
    expect(model.totals.discount).toBeNull();
    expect(model.totals.round_off).toBeNull();
    expect(model.totals.received.text).toBe("₹118.00");
    expect(model.totals.balance.text).toBe("₹0.00");
    expect(model.totals.paid_in_full).toBe(true);
  });

  test("does not print GST wording, GSTIN, tax columns, or zero optional totals for a non-GST sale", () => {
    const sale = makeSale();
    sale.gst_applied = false;
    sale.shop_snapshot.gstin = "27ABCDE1234F1Z5";
    sale.items = [{ ...item(), tax_paise: 1800 }];
    sale.total_paise = 10000;
    const model = buildInvoiceModel(sale, []);

    expect(model.title).toBe("Invoice");
    expect(model.gstin).toBeNull();
    expect(model.columns.tax).toBeNull();
    expect(model.items[0]?.gst_rate).toBeNull();
    expect(model.items[0]?.tax).toBeNull();
    expect(model.totals.gst).toBeNull();
    expect(model.totals.discount).toBeNull();
    expect(model.totals.round_off).toBeNull();
  });

  test("includes prescription rows, PD, vision, doctor, and remark only from a saved prescription/sale", () => {
    const prescription: InvoicePrescriptionSnapshot = {
      rx_date: "2026-10-18",
      r_sph: -1.25,
      r_cyl: -0.5,
      r_axis: 90,
      r_add: 1,
      l_sph: 1.25,
      l_cyl: 0,
      l_axis: null,
      l_add: 1,
      pd_total: null,
      r_pd: 31,
      l_pd: 32,
      r_va: "6/6",
      l_va: null,
      purpose: "Reading",
      doctor_name: "Dr Rao",
      notes: null
    };
    const sale = makeSale();
    sale.prescription = prescription;
    sale.notes = "Saved remark";
    const model = buildInvoiceModel(sale, []);

    expect(model.doctor).toBe("Dr Rao");
    expect(model.remark).toBe("Saved remark");
    expect(model.prescription?.date).toBe("18/10/2026");
    expect(model.prescription?.rows[0]).toEqual({ eye: "R", sph: "−1.25", cyl: "−0.50", axis: "90", add: "+1.00" });
    expect(model.prescription?.pd).toBe("31 / 32");
    expect(model.prescription?.vision).toEqual({ right: "6/6", left: null });

    sale.prescription = null;
    const withoutRx = buildInvoiceModel(sale, []);
    expect(withoutRx.prescription).toBeNull();
    expect(withoutRx.doctor).toBeNull();
  });

  test("formats invoice and delivery dates as dd/mm/yyyy in IST", () => {
    const sale = makeSale();
    sale.created_at = "2026-10-18T18:30:00.000Z";
    sale.delivery_date = "2026-11-02";
    const model = buildInvoiceModel(sale, []);

    expect(model.header.invoice_date).toBe("19/10/2026");
    expect(model.delivery_date).toBe("02/11/2026");
  });

  test("omits the shop phone line when both saved numbers are empty", () => {
    const sale = makeSale();
    sale.shop_snapshot.phone = null;
    sale.shop_snapshot.phone2 = null;
    expect(buildInvoiceModel(sale, []).header.phone).toBeNull();
  });

  test("marks cancelled invoices and does not call them paid in full", () => {
    const sale = makeSale();
    sale.status = "cancelled";
    const model = buildInvoiceModel(sale, [payment(0)]);

    expect(model.cancelled).toBe(true);
    expect(model.cancelled_label).toBe("CANCELLED");
    expect(model.totals.payment_status).toBe("Cancelled");
    expect(model.totals.paid_in_full).toBe(false);
  });

  test("keeps all ten item rows and caps payment lines with overflow metadata", () => {
    const sale = makeSale();
    sale.items = Array.from({ length: 10 }, (_, index) => ({ ...item(index), category_name: `Category ${index + 1}` }));
    const model = buildInvoiceModel(sale, Array.from({ length: 12 }, (_, index) => payment(index, 100)));

    expect(model.items).toHaveLength(10);
    expect(model.items[9]?.category_main_label).toBe("Category 10");
    expect(model.payments.lines).toHaveLength(4);
    expect(model.payments.overflow).toEqual(expect.objectContaining({ count: 8, net_paise: 800 }));
    expect(model.logo_ids).toEqual(["logo-saved"]);
    expect(model.billed_by).toBe("Saved Staff");
    expect(model.terms).toBe("Saved terms");
  });

  test("does not invent a brand strip for a legacy sale without logo IDs", () => {
    const sale = makeSale();
    delete sale.logo_ids;

    expect(buildInvoiceModel(sale, []).logo_ids).toEqual([]);
  });
});
