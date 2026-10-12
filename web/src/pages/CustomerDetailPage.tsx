import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { customerDetailSchema, customerSchema, type CustomerDetail } from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { formatAxis, formatRxValue, type PrescriptionInput } from "../../../shared/rx";
import { RxForm, emptyPrescription } from "../components/RxForm";

function formatPaise(value: number): string {
  const negative = value < 0;
  const absolute = Math.abs(Math.trunc(value));
  const rupees = Math.floor(absolute / 100).toString();
  const paise = String(absolute % 100).padStart(2, "0");
  return `${negative ? "−" : ""}₹${rupees}.${paise}`;
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    const fields = error.fields ? Object.values(error.fields).join(" ") : "";
    return fields ? `${error.message}: ${fields}` : error.message;
  }
  return "Unable to load this customer. Please try again.";
}

export function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [addingRx, setAddingRx] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  async function load() {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(customerDetailSchema.parse(await apiRequest<unknown>(`/api/customers/${id}`)));
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [id]);

  async function saveCustomer(next: Partial<CustomerDetail["customer"]>) {
    if (!id || !detail) return;
    setSaving(true); setServerError(null);
    try {
      const updated = customerSchema.parse(await jsonRequest<unknown>(`/api/customers/${id}`, "PATCH", next));
      setDetail({ ...detail, customer: updated });
      setEditing(false);
    } catch (caught) { setServerError(errorText(caught)); } finally { setSaving(false); }
  }

  async function savePrescription(value: PrescriptionInput) {
    if (!id || !detail) return;
    setSaving(true); setServerError(null);
    try {
      await jsonRequest(`/api/customers/${id}/prescriptions`, "POST", value);
      setAddingRx(false);
      await load();
    } catch (caught) { setServerError(errorText(caught)); } finally { setSaving(false); }
  }

  if (loading) return <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8"><p className="text-sm text-muted">Loading customer…</p></main>;
  if (error || !detail) return <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8"><section className="rounded-token border border-danger/30 bg-danger/10 p-5"><p className="text-sm text-danger">{error ?? "Customer not found"}</p><button className="mt-4 underline" type="button" onClick={() => navigate("/customers")}>Back to customers</button></section></main>;

  const { customer, sales, prescriptions, dues_paise } = detail;
  return (
    <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
      <Link className="text-sm text-muted hover:text-text" to="/customers">← Customers</Link>
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Customer profile</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">{customer.name}</h1><p className="mt-2 text-sm text-muted">{customer.phone}</p></div><div className={`rounded-full px-4 py-2 text-sm font-medium ${dues_paise > 0 ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`}>{dues_paise > 0 ? `${formatPaise(dues_paise)} due` : "No dues"}</div></div>

      <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Contact details</h2><button className="min-h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => setEditing((current) => !current)}>{editing ? "Cancel" : "Edit"}</button></div>{editing ? <EditCustomerForm customer={customer} busy={saving} error={serverError} onSave={(next) => void saveCustomer(next)} /> : <dl className="mt-5 grid gap-5 sm:grid-cols-2"><div><dt className="text-xs uppercase tracking-[0.14em] text-muted">Phone</dt><dd className="mt-1 text-sm">{customer.phone}</dd></div><div><dt className="text-xs uppercase tracking-[0.14em] text-muted">Alternate phone</dt><dd className="mt-1 text-sm">{customer.alt_phone ?? "—"}</dd></div><div><dt className="text-xs uppercase tracking-[0.14em] text-muted">Email</dt><dd className="mt-1 text-sm">{customer.email ?? "—"}</dd></div><div><dt className="text-xs uppercase tracking-[0.14em] text-muted">State code</dt><dd className="mt-1 text-sm">{customer.state_code ?? "—"}</dd></div><div className="sm:col-span-2"><dt className="text-xs uppercase tracking-[0.14em] text-muted">Address</dt><dd className="mt-1 whitespace-pre-wrap text-sm">{customer.address ?? "—"}</dd></div>{customer.notes ? <div className="sm:col-span-2"><dt className="text-xs uppercase tracking-[0.14em] text-muted">Notes</dt><dd className="mt-1 whitespace-pre-wrap text-sm">{customer.notes}</dd></div> : null}</dl>}</section>

      <section className="mt-6 rounded-token border border-border bg-surface p-6 shadow-soft"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Prescription history</h2><p className="mt-1 text-sm text-muted">Saved prescriptions are immutable. Add a new version to supersede one.</p></div><button className="min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast" type="button" onClick={() => { setAddingRx((current) => !current); setServerError(null); }}>{addingRx ? "Close" : "Add prescription"}</button></div>{addingRx ? <div className="mt-6 border-t border-border pt-6"><RxForm initialValue={emptyPrescription()} busy={saving} serverError={serverError} onSubmit={savePrescription} /></div> : null}<div className="mt-6 space-y-3">{prescriptions.length === 0 ? <p className="rounded-token border border-dashed border-border p-5 text-sm text-muted">No prescriptions saved yet.</p> : prescriptions.map((rx) => <PrescriptionCard key={rx.id} prescription={rx} />)}</div></section>

       <section className="mt-6 rounded-token border border-border bg-surface p-6 shadow-soft"><div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold">Sales history</h2><p className="mt-1 text-sm text-muted">History across the shared platform, grouped by shop.</p></div><span className="text-sm text-muted">{sales.length} shown</span></div><div className="mt-5 space-y-3">{sales.length === 0 ? <p className="rounded-token border border-dashed border-border p-5 text-sm text-muted">No sales yet.</p> : sales.map((sale) => <Link to={`/sales/${sale.id}`} key={sale.id} className="flex flex-wrap items-center justify-between gap-4 rounded-token border border-border p-4 hover:border-accent"><div><p className="font-medium">{sale.invoice_no}</p><p className="mt-1 text-sm text-muted">{sale.shop_name} · {displayDate(sale.created_at)}</p></div><div className="text-right"><p className="font-medium">{formatPaise(sale.total_paise)}</p><p className={`mt-1 text-xs ${sale.payment_status === "Cancelled" ? "text-muted" : sale.payment_status === "Paid" ? "text-success" : "text-amber-700 dark:text-amber-300"}`}>{sale.payment_status}{sale.payment_status === "Due" ? ` · ${formatPaise(sale.balance_paise)} due` : ""}</p></div></Link>)}</div></section>
    </main>
  );
}

function EditCustomerForm({ customer, busy, error, onSave }: { customer: CustomerDetail["customer"]; busy: boolean; error: string | null; onSave: (value: Partial<CustomerDetail["customer"]>) => void }) {
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone);
  const [email, setEmail] = useState(customer.email ?? "");
  const [address, setAddress] = useState(customer.address ?? "");
  const [notes, setNotes] = useState(customer.notes ?? "");
  return <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); onSave({ name, phone, email: email || null, address: address || null, notes: notes || null }); }}><label className="text-sm font-medium">Name<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" required value={name} onChange={(event) => setName(event.target.value)} /></label><label className="text-sm font-medium">Phone<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" required value={phone} onChange={(event) => setPhone(event.target.value)} /></label><label className="text-sm font-medium">Email<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label className="text-sm font-medium">Address<textarea className="mt-2 min-h-20 w-full rounded-token border border-border bg-bg px-3 py-2" value={address} onChange={(event) => setAddress(event.target.value)} /></label><label className="text-sm font-medium sm:col-span-2">Notes<textarea className="mt-2 min-h-20 w-full rounded-token border border-border bg-bg px-3 py-2" value={notes} onChange={(event) => setNotes(event.target.value)} /></label>{error ? <p className="text-sm text-danger sm:col-span-2" role="alert">{error}</p> : null}<button className="min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast sm:col-span-2" type="submit" disabled={busy}>{busy ? "Saving…" : "Save details"}</button></form>;
}

function PrescriptionCard({ prescription }: { prescription: CustomerDetail["prescriptions"][number] }) {
  return <article className="rounded-token border border-border bg-bg/40 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">{displayDate(prescription.rx_date)}</p><p className="mt-1 text-sm text-muted">R {formatRxValue(prescription.r_sph)} / {formatRxValue(prescription.r_cyl)} × {formatAxis(prescription.r_axis)} · L {formatRxValue(prescription.l_sph)} / {formatRxValue(prescription.l_cyl)} × {formatAxis(prescription.l_axis)}</p></div><span className="text-xs text-muted">Immutable record</span></div><div className="mt-3 grid gap-2 text-sm text-muted sm:grid-cols-3"><span>ADD: R {formatRxValue(prescription.r_add)} / L {formatRxValue(prescription.l_add)}</span><span>PD: {prescription.pd_total ?? prescription.r_pd ?? prescription.l_pd ?? "—"}</span><span>{prescription.purpose ?? "Purpose not recorded"}</span></div>{prescription.notes ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{prescription.notes}</p> : null}</article>;
}
