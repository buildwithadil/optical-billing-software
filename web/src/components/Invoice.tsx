import type { CSSProperties, ReactNode } from "react";
import { formatINR } from "../../../shared/money";
import { paperFormatFromSnapshot } from "../../../shared/paper-format";
import { formatAxis, formatRxValue } from "../../../shared/rx";
import { bestContrastText } from "../../../shared/theme";
import { lensNameForItem, type SaleResponse } from "../lib/sales";
import { Button } from "./ui";

interface InvoiceProps {
  sale: SaleResponse;
  onBack: () => void;
  onNewSale: () => void;
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

function displayDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

function parseDetails(value: string | null): string {
  if (!value) return "";
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return "";
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([key, entry]) => key.toLocaleLowerCase() !== "hsn" && typeof entry === "string" && entry.trim())
      .map(([key, entry]) => `${key.replaceAll("_", " ")}: ${String(entry)}`)
      .join(" · ");
  } catch { return ""; }
}

function addressLine(sale: SaleResponse): string {
  const shop = sale.shop_snapshot;
  return [shop.address, shop.city, shop.state, shop.pincode].filter(Boolean).join(", ");
}

function formatRoundOff(value: number): string {
  if (value === 0) return formatINR(0);
  return value < 0 ? `− ${formatINR(Math.abs(value))}` : `+ ${formatINR(value)}`;
}

function displayPd(prescription: NonNullable<SaleResponse["prescription"]>): string {
  if (prescription.pd_total !== null) return String(prescription.pd_total);
  const monocular = [prescription.r_pd, prescription.l_pd].filter((value): value is number => value !== null).join(" / ");
  return monocular || "—";
}

function phoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/gu, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function whatsappHref(sale: SaleResponse): string {
  const message = [
    sale.shop_snapshot.name,
    `Invoice ${sale.invoice_no}`,
    `Total ${formatINR(sale.total_paise)}`,
    `Paid ${formatINR(sale.paid_paise)}`,
    `Balance ${formatINR(sale.balance_paise)}`
  ].join("\n");
  return `https://wa.me/${phoneForWhatsApp(sale.customer_snapshot.phone)}?text=${encodeURIComponent(message)}`;
}

function Section({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return <section className={`invoice-section ${className}`}>{title ? <h2 className="invoice-section-title">{title}</h2> : null}{children}</section>;
}

export function Invoice({ sale, onBack, onNewSale }: InvoiceProps) {
  const shop = sale.shop_snapshot;
  const paperFormat = paperFormatFromSnapshot(shop);
  const gst = sale.gst_applied;
  const interstate = Boolean(shop.state_code && sale.customer_snapshot.state_code && shop.state_code !== sale.customer_snapshot.state_code);
  const configuredAccent = shop.invoice_accent?.trim() ?? "";
  const accent = /^#[0-9a-f]{6}$/iu.test(configuredAccent) ? configuredAccent : "rgb(var(--accent))";
  const accentContrast = /^#[0-9a-f]{6}$/iu.test(configuredAccent)
    ? bestContrastText(configuredAccent) ?? "rgb(var(--text))"
    : "rgb(var(--accent-contrast))";
  const invoiceStyle = {
    "--invoice-accent": accent,
    "--invoice-accent-contrast": accentContrast
  } as CSSProperties;

  return <>
    <style>{`@media print { @page { size: ${paperFormat === "THERMAL80" ? "80mm auto" : paperFormat === "5X7" ? "5in 7in" : "A4"}; margin: ${paperFormat === "THERMAL80" ? "4mm" : paperFormat === "5X7" ? "6mm" : "10mm"}; } }`}</style>
    <main className="invoice-screen">
      <div className="invoice-toolbar no-print">
         <Button className="invoice-control invoice-control-secondary" variant="secondary" size="sm" type="button" onClick={onBack}>← Back</Button>
        <div className="invoice-control-group">
           <Button className="invoice-control invoice-control-primary" variant="primary" size="sm" type="button" onClick={() => window.print()}>Print / Save PDF</Button>
          <a className="invoice-control invoice-control-secondary" href={whatsappHref(sale)} target="_blank" rel="noreferrer">WhatsApp</a>
           <Button className="invoice-control invoice-control-secondary" variant="secondary" size="sm" type="button" onClick={onNewSale}>New sale</Button>
        </div>
      </div>

      <section className="invoice-phone-preview no-print" aria-label="Invoice phone preview">
       <p className="text-sm text-muted">{shop.name}</p>
         <h1 className="mt-1 font-display text-2xl font-bold">{sale.invoice_no}</h1>
         <p className="mt-2 text-sm text-muted">Billed by: {sale.shop_snapshot.billed_by ?? "Unknown"}</p>
         <div className="mt-5 divide-y divide-rule border-y border-rule">{sale.items.map((item) => <div className="flex justify-between gap-4 py-4" key={item.id}><span><strong>{item.category_name}</strong>{item.name !== item.category_name ? <span className="invoice-muted mt-1 block">{item.name}</span> : null}{lensNameForItem(item) ? <span className="mt-1 block text-sm text-muted">{lensNameForItem(item)}</span> : null}<span className="mt-1 block text-sm text-muted">{item.qty} × {formatINR(item.unit_price_paise)}</span></span><strong>{formatINR(item.line_total_paise)}</strong></div>)}</div>
        <div className="mt-5 space-y-2 border-b border-rule pb-5 text-sm"><div className="flex justify-between"><span className="text-muted">Subtotal</span><span>{formatINR(sale.subtotal_paise)}</span></div><div className="flex justify-between"><span className="text-muted">Discount</span><span>− {formatINR(sale.discount_paise)}</span></div><div className="flex justify-between text-lg font-bold"><span>Total</span><span>{formatINR(sale.total_paise)}</span></div><div className="flex justify-between"><span className="text-muted">Balance due</span><span>{formatINR(sale.balance_paise)}</span></div></div>
        <div className="mt-5 flex gap-2"><Button variant="primary" type="button" onClick={() => window.print()}>Print / Save PDF</Button><Button variant="secondary" type="button" onClick={onNewSale}>New sale</Button></div>
      </section>

      <article className="invoice-page" data-paper-format={paperFormat} style={invoiceStyle}>
        {sale.status === "cancelled" ? <div className="invoice-watermark" aria-hidden="true">CANCELLED</div> : null}
        <header className="invoice-header">
          <div className="invoice-shop-identity">
            {shop.logo_data_url ? <img className="invoice-logo" src={shop.logo_data_url} alt="" /> : null}
            <div>
              <p className="invoice-shop-name">{shop.name}</p>
              {shop.legal_name && shop.legal_name !== shop.name ? <p className="invoice-muted">{shop.legal_name}</p> : null}
              <p className="invoice-muted">{addressLine(sale) || "—"}</p>
              {shop.phone ? <p className="invoice-muted">{shop.phone}</p> : null}
              {shop.email ? <p className="invoice-muted">{shop.email}</p> : null}
            </div>
          </div>
          <div className="invoice-heading-block">
            <p className="invoice-title">{gst ? "Tax Invoice" : "Invoice"}</p>
            {gst ? <p className="invoice-gstin">GSTIN: {shop.gstin}</p> : null}
             {shop.invoice_header ? <p className="invoice-muted invoice-header-note">{shop.invoice_header}</p> : null}
             <p className="invoice-muted">Billed by: {shop.billed_by ?? "Unknown"}</p>
          </div>
        </header>

        <div className="invoice-meta">
          <div><span className="invoice-label">Invoice no.</span><strong>{sale.invoice_no}</strong></div>
          <div><span className="invoice-label">Date</span><strong>{displayDate(sale.created_at)}</strong></div>
        </div>

        <Section className="invoice-customer-block">
          <div><span className="invoice-label">Bill to</span><strong>{sale.customer_snapshot.name}</strong><span>{sale.customer_snapshot.phone}</span></div>
          {sale.customer_snapshot.address ? <div className="invoice-customer-address">{sale.customer_snapshot.address}</div> : null}
        </Section>

        <Section>
          <table className="invoice-table">
             <thead><tr><th className="invoice-item-cell">Item</th><th>Details</th><th className="invoice-number-cell">Qty</th><th className="invoice-number-cell">Rate</th>{gst ? <th className="invoice-number-cell">Tax</th> : null}<th className="invoice-number-cell">Amount</th></tr></thead>
             <tbody>{sale.items.map((item) => <tr key={item.id}><td className="invoice-item-cell"><strong>{item.category_name}</strong>{item.name !== item.category_name ? <span className="invoice-muted">{item.name}</span> : null}</td><td>{parseDetails(item.details_json) || (lensNameForItem(item) ? `Lens name: ${lensNameForItem(item)}` : "—")}</td><td className="invoice-number-cell">{item.qty}</td><td className="invoice-number-cell">{formatINR(item.unit_price_paise)}</td>{gst ? <td className="invoice-number-cell">{formatINR(item.tax_paise)}</td> : null}<td className="invoice-number-cell"><strong>{formatINR(item.line_total_paise)}</strong></td></tr>)}</tbody>
          </table>
        </Section>

        <Section className="invoice-totals-section">
          <div className="invoice-totals">
            <div><span>Subtotal</span><span>{formatINR(sale.subtotal_paise)}</span></div>
            <div><span>Discount</span><span>− {formatINR(sale.discount_paise)}</span></div>
            {gst ? <div><span>Taxable value</span><span>{formatINR(sale.taxable_paise)}</span></div> : null}
            {gst ? interstate ? <div className="invoice-tax-breakup"><span>IGST</span><span>{formatINR(sale.igst_paise)}</span></div> : <><div className="invoice-tax-breakup"><span>CGST</span><span>{formatINR(sale.cgst_paise)}</span></div><div className="invoice-tax-breakup"><span>SGST</span><span>{formatINR(sale.sgst_paise)}</span></div></> : null}
            <div><span>Round-off</span><span>{formatRoundOff(sale.round_off_paise)}</span></div>
            <div className="invoice-total-row"><strong>Total</strong><strong>{formatINR(sale.total_paise)}</strong></div>
          </div>
        </Section>

        <Section title="Payments received">
          {sale.payments.length === 0 ? <p className="invoice-muted">No payments recorded.</p> : <div className="invoice-payment-list">{sale.payments.map((payment) => <div className="invoice-payment-row" key={payment.id}><span>{displayDateTime(payment.received_at)} · {payment.kind} · {payment.method.toUpperCase()}{payment.upi_ref ? ` · UTR ${payment.upi_ref}` : ""}</span><strong className={payment.kind === "refund" ? "invoice-negative" : ""}>{payment.kind === "refund" ? "− " : ""}{formatINR(payment.amount_paise)}</strong></div>)}</div>}
          <div className="invoice-balance"><div><span>Paid</span><strong>{formatINR(sale.paid_paise)}</strong></div><div><span>Balance due</span><strong>{formatINR(sale.balance_paise)}</strong></div><div><span>Status</span><strong>{sale.payment_status}</strong></div></div>
        </Section>

        {sale.prescription ? <Section title="Prescription" className="invoice-prescription"><div className="invoice-rx-grid"><span></span><strong>SPH</strong><strong>CYL</strong><strong>AXIS</strong><strong>ADD</strong><strong>R</strong><span>{formatRxValue(sale.prescription.r_sph)}</span><span>{formatRxValue(sale.prescription.r_cyl)}</span><span>{formatAxis(sale.prescription.r_axis)}</span><span>{formatRxValue(sale.prescription.r_add)}</span><strong>L</strong><span>{formatRxValue(sale.prescription.l_sph)}</span><span>{formatRxValue(sale.prescription.l_cyl)}</span><span>{formatAxis(sale.prescription.l_axis)}</span><span>{formatRxValue(sale.prescription.l_add)}</span></div><p className="invoice-muted">PD: {displayPd(sale.prescription)} mm{sale.prescription.purpose ? ` · ${sale.prescription.purpose}` : ""}</p></Section> : null}

        <footer className="invoice-footer">
          {shop.invoice_terms ? <p className="invoice-terms">{shop.invoice_terms}</p> : null}
          {shop.invoice_footer ? <p>{shop.invoice_footer}</p> : null}
          <p className="invoice-thank-you">Thank you</p>
        </footer>
      </article>
    </main>
  </>;
}
