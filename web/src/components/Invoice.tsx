import type { CSSProperties, ReactNode } from "react";
import { buildInvoiceModel, type InvoiceItemRow, type InvoiceModel, type InvoiceMoney } from "../../../shared/invoiceModel";
import type { BrandLogo } from "../../../shared/schemas";
import type { SaleResponse } from "../lib/sales";
import { Button, useToast } from "./ui";
import { ShareInvoiceButton } from "./ShareInvoiceButton";

interface InvoiceProps {
  sale: SaleResponse;
  brandLogos: BrandLogo[];
  onBack: () => void;
  onNewSale: () => void;
}

interface InvoiceDocumentProps {
  model: InvoiceModel;
  brandLogos: BrandLogo[];
  className?: string;
}

function moneyText(value: InvoiceMoney, withRupee = false): string {
  return withRupee ? value.text : value.text.replaceAll("₹", "");
}

function Section({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return <section className={`invoice-section ${className}`}>{title ? <h2 className="invoice-section-title">{title}</h2> : null}{children}</section>;
}

function ItemLabel({ item }: { item: InvoiceItemRow }) {
  return <><strong>{item.category_main_label}</strong>{item.lens_muted_label ? <span className="invoice-muted">{item.lens_muted_label}</span> : null}</>;
}

function CustomerRow({ model }: { model: InvoiceModel }) {
  return <Section className="invoice-customer-row">
    <div className="invoice-customer-main">
      <span className="invoice-label">Bill to</span>
      <strong>{model.customer.name}</strong>
      <span>{model.customer.phone}</span>
      {model.customer.alt_phone ? <span>{model.customer.alt_phone}</span> : null}
      {model.customer.email ? <span>{model.customer.email}</span> : null}
      {model.customer.address ? <span className="invoice-muted invoice-pre-wrap">{model.customer.address}</span> : null}
      {model.remark ? <p className="invoice-remark"><span className="invoice-label">Remark</span><span className="invoice-pre-wrap">{model.remark}</span></p> : null}
    </div>
    <div className="invoice-customer-details">
      {model.doctor ? <div><span className="invoice-label">Prescribed by</span><span>{model.doctor}</span></div> : null}
    </div>
  </Section>;
}

function ItemsTable({ model }: { model: InvoiceModel }) {
  return <Section className="invoice-items-section">
    <table className="invoice-table">
      <thead>
        <tr>
          <th className="invoice-index-cell">#</th>
          <th className="invoice-item-cell">{model.columns.item}</th>
          <th className="invoice-number-cell">{model.columns.qty}</th>
          <th className="invoice-number-cell">{model.columns.rate}</th>
          {model.columns.tax ? <th className="invoice-number-cell">{model.columns.tax}</th> : null}
          <th className="invoice-number-cell">{model.columns.amount}</th>
        </tr>
      </thead>
      <tbody>
        {model.items.map((item, index) => <tr key={`${item.category_main_label}-${index}`}>
          <td className="invoice-index-cell">{index + 1}</td>
          <td className="invoice-item-cell"><ItemLabel item={item} /></td>
          <td className="invoice-number-cell">{item.qty}</td>
          <td className="invoice-number-cell">{moneyText(item.rate)}</td>
          {model.columns.tax ? <td className="invoice-number-cell">{item.gst_rate}</td> : null}
          <td className="invoice-number-cell"><strong>{moneyText(item.amount)}</strong></td>
        </tr>)}
      </tbody>
    </table>
  </Section>;
}

function Prescription({ model }: { model: InvoiceModel }) {
  const prescription = model.prescription;
  if (!prescription) return null;
  return <Section title="Prescription" className="invoice-prescription">
    <div className="invoice-rx-grid">
      <span></span><strong>SPH</strong><strong>CYL</strong><strong>AXIS</strong><strong>ADD</strong>
      {prescription.rows.map((row) => <div className="invoice-rx-row" key={row.eye}>
        <strong>{row.eye}</strong><span>{row.sph ?? "—"}</span><span>{row.cyl ?? "—"}</span><span>{row.axis ?? "—"}</span><span>{row.add ?? "—"}</span>
      </div>)}
    </div>
    {prescription.pd_text ? <p>{prescription.pd_text}{prescription.purpose ? ` · ${prescription.purpose}` : ""}</p> : prescription.purpose ? <p>{prescription.purpose}</p> : null}
    {prescription.vision ? <p>VA: R {prescription.vision.right ?? "—"} · L {prescription.vision.left ?? "—"}</p> : null}
    {prescription.notes ? <p className="invoice-pre-wrap">{prescription.notes}</p> : null}
  </Section>;
}

function Totals({ model }: { model: InvoiceModel }) {
  const { totals } = model;
  const taxableText = totals.gst
    ? totals.gst.groups.length === 1
      ? moneyText(totals.gst.groups[0].taxable)
      : totals.gst.groups.map((group) => `${group.rate_label} ${moneyText(group.taxable)}`).join(" · ")
    : "";
  return <div className="invoice-totals">
    <div><span>Gross</span><span>{moneyText(totals.gross)}</span></div>
    {totals.discount ? <div><span>Discount</span><span>{moneyText(totals.discount)}</span></div> : null}
    {totals.gst ? <div className="invoice-gst-breakup"><span>Taxable</span><span>{taxableText || moneyText(totals.gross)}</span></div> : null}
    {totals.gst?.groups.map((group) => group.cgst && group.sgst ? [
      <div className="invoice-gst-breakup" key={`${group.rate_bp}-cgst`}><span>{group.rate_label} CGST</span><span>{moneyText(group.cgst)}</span></div>,
      <div className="invoice-gst-breakup" key={`${group.rate_bp}-sgst`}><span>{group.rate_label} SGST</span><span>{moneyText(group.sgst)}</span></div>
    ] : <div className="invoice-gst-breakup" key={`${group.rate_bp}-igst`}><span>{group.rate_label} IGST</span><span>{moneyText(group.igst ?? group.tax)}</span></div>)}
    {totals.round_off ? <div><span>Round-off</span><span>{moneyText(totals.round_off)}</span></div> : null}
    <div className="invoice-total-row"><strong>Total</strong><strong>{moneyText(totals.total, true)}</strong></div>
    <div className="invoice-paid-row"><span>{totals.paid_in_full ? "Paid in full" : "Paid"}</span><strong>{moneyText(totals.received)}</strong></div>
    <div className="invoice-balance"><span>Balance due</span><strong>{moneyText(totals.balance, true)}</strong></div>
  </div>;
}

function Payments({ model }: { model: InvoiceModel }) {
  return <div className="invoice-payments">
    <h2 className="invoice-section-title">Payments received</h2>
    {model.payments.lines.length ? <div className="invoice-payment-list">{model.payments.lines.map((payment) => <div className="invoice-payment-row" key={payment.id}><span>{payment.label}</span><strong className={payment.kind === "refund" ? "invoice-negative" : ""}>{moneyText(payment.amount)}</strong></div>)}</div> : <p className="invoice-muted">{model.payments.empty_label}</p>}
    {model.payments.overflow ? <p className="invoice-overflow">+{model.payments.overflow.count} more</p> : null}
  </div>;
}

function InvoiceClosing({ model }: { model: InvoiceModel }) {
  const terms = model.terms?.split(/\r?\n/u).slice(0, 5).join("\n") ?? null;
  return <div className="invoice-closing">
    <div className="invoice-terms-block">{terms ? <><h2 className="invoice-section-title">Terms</h2><p className="invoice-pre-wrap">{terms}</p></> : null}</div>
    <div className="invoice-totals-column">
      <Totals model={model} />
      <Payments model={model} />
    </div>
  </div>;
}

function selectedBrandLogos(model: InvoiceModel, brandLogos: BrandLogo[]): BrandLogo[] {
  const byId = new Map(brandLogos.map((logo) => [logo.id, logo]));
  return model.logo_ids.map((id) => byId.get(id)).filter((logo): logo is BrandLogo => Boolean(logo));
}

function InvoiceDocument({ model, brandLogos, className = "" }: InvoiceDocumentProps) {
  const logos = selectedBrandLogos(model, brandLogos);
  return <article className={`invoice-page ${className}`} data-paper-format={model.paper_format}>
    {model.cancelled_label ? <div className="invoice-watermark" aria-hidden="true">{model.cancelled_label}</div> : null}
    <header className="invoice-header">
      <div className="invoice-shop-identity">
        {model.header.logo_data_url ? <img className="invoice-logo" src={model.header.logo_data_url} alt="" /> : null}
        <div>
          <p className="invoice-shop-name">{model.header.shop_name}</p>
          {model.header.legal_name && model.header.legal_name !== model.header.shop_name ? <p className="invoice-muted">{model.header.legal_name}</p> : null}
          <p className="invoice-muted">{model.header.address || "—"}</p>
          {model.header.phone ? <p className="invoice-muted">{model.header.phone}</p> : null}
          {model.gstin ? <p className="invoice-muted">GSTIN: {model.gstin}</p> : null}
        </div>
      </div>
      <div className="invoice-heading-block">
        <p className="invoice-title">{model.title}</p>
        {model.header.note ? <p className="invoice-muted invoice-header-note">{model.header.note}</p> : null}
        <dl className="invoice-header-meta">
          <div><dt>Invoice no.</dt><dd>{model.header.invoice_no}</dd></div>
          <div><dt>Date</dt><dd>{model.header.invoice_date} {model.header.invoice_time}</dd></div>
          {model.delivery_date ? <div><dt>Delivery</dt><dd>{model.delivery_date}</dd></div> : null}
        </dl>
      </div>
    </header>

    <CustomerRow model={model} />
    <ItemsTable model={model} />
    <Prescription model={model} />

    <div className="invoice-last-page">
      <InvoiceClosing model={model} />
      {model.paper_format !== "THERMAL80" && logos.length ? <div className="invoice-brand-strip" aria-label="Invoice brand logos">{logos.map((logo) => <img key={logo.id} data-logo-id={logo.id} src={logo.data_url} alt={logo.name} />)}</div> : null}
       <footer className="invoice-footer">
         <p>Billed by {model.billed_by ?? "Unknown"}</p>
       </footer>
    </div>
  </article>;
}

export function Invoice({ sale, brandLogos, onBack, onNewSale }: InvoiceProps) {
  const model = buildInvoiceModel(sale, sale.payments);
  const pageSize = model.paper_format === "THERMAL80" ? "80mm auto" : model.paper_format === "5X7" ? "5in 7in" : "A4";
  const pageMargin = model.paper_format === "THERMAL80" ? "4mm" : model.paper_format === "5X7" ? "5mm" : "12mm";
  const configuredAccent = model.accent?.trim() ?? "";
  const accent = /^#[0-9a-f]{6}$/iu.test(configuredAccent) ? configuredAccent : "rgb(var(--accent))";
  const invoiceStyle = { "--invoice-accent": accent } as CSSProperties;
  const toast = useToast();
  const print = () => { toast.show("Invoice downloaded"); window.print(); };

  return <>
    <style>{`@media print { @page { size: ${pageSize}; margin: ${pageMargin}; } }`}</style>
    <main className="invoice-screen">
      <div className="invoice-toolbar no-print">
        <Button className="invoice-control invoice-control-secondary" variant="secondary" size="sm" type="button" onClick={onBack}>← Back</Button>
        <div className="invoice-control-group invoice-toolbar-actions">
          <Button className="invoice-control invoice-control-primary" variant="primary" size="sm" type="button" onClick={print}>Print / Save PDF</Button>
          <ShareInvoiceButton sale={sale} brandLogos={brandLogos} className="invoice-control invoice-control-secondary" />
          <Button className="invoice-control invoice-control-secondary" variant="secondary" size="sm" type="button" onClick={onNewSale}>New sale</Button>
        </div>
      </div>

      <section className="invoice-phone-preview" aria-label="Invoice preview" style={invoiceStyle}>
         <InvoiceDocument model={model} brandLogos={brandLogos} />
         <div className="invoice-phone-actions no-print">
          <Button className="invoice-phone-action" variant="secondary" type="button" onClick={onBack}>Back</Button>
          <Button className="invoice-phone-action" variant="secondary" type="button" onClick={print}>Print</Button>
          <ShareInvoiceButton sale={sale} brandLogos={brandLogos} className="invoice-phone-action invoice-phone-share" />
         </div>
      </section>
    </main>
  </>;
}
