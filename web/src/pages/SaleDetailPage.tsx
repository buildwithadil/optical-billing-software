import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatINR } from "../../../shared/money";
import { cancelSaleSchema, type PublicShop } from "../../../shared/schemas";
import { PaymentPanel, type PaymentPayload, type PaymentSubmissionResult } from "../components/PaymentPanel";
import { useAuth } from "../auth/AuthContext";
import { apiErrorMessage, ApiError, apiRequest, jsonRequest } from "../lib/api";
import { cacheSale, deleteCachedSale, lensNameForItem, paymentCacheKey, readCachedSale, type SaleResponse } from "../lib/sales";
import { Badge, Button, Input, Page, SegmentedControl, Textarea, useToast } from "../components/ui";
import { useSchemaForm } from "../hooks/useSchemaForm";
import { refundTextFormSchema } from "../lib/form-schemas";

function errorText(error: unknown): string {
  return apiErrorMessage(error);
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

function statusBadge(status: SaleResponse["payment_status"]) { return status === "Paid" ? <Badge variant="paid">Paid</Badge> : status === "Due" ? <Badge variant="due">Due</Badge> : <Badge variant="cancelled">Cancelled</Badge>; }

function snapshotShop(shop: PublicShop, sale: SaleResponse): PublicShop {
  return shop.id === sale.shop_id ? shop : {
    id: sale.shop_id,
    name: "Shop",
    address: null,
    city: null,
    state: null,
    state_code: null,
    phone: null,
    gst_applied: false,
    tax_inclusive: true,
    upi_vpa: null,
    upi_payee_name: null
  };
}

export function SaleDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { shops, user } = useAuth();
  const toast = useToast();
  const [sale, setSale] = useState<SaleResponse | null>(null);
  const [loading, setLoading] = useState(() => !sale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"cancel" | "refund" | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<"cash" | "upi">("cash");
  const [refundReason, setRefundReason] = useState("");
  const [refundRef, setRefundRef] = useState("");
  const [refundId, setRefundId] = useState(() => crypto.randomUUID());
  const cancelValidation = useSchemaForm(cancelSaleSchema, { reason: cancelReason });
  const refundFormSchema = refundTextFormSchema
    .refine((value) => value.amount_paise <= (sale?.paid_paise ?? 0), { path: ["amount_paise"], message: "Refund cannot exceed the paid amount" });
  const refundValidation = useSchemaForm(refundFormSchema, { id: refundId, method: refundMethod, amount_paise: refundAmount, note: refundReason, upi_ref: refundMethod === "upi" ? refundRef.trim() || null : null });
  useEffect(() => { cancelValidation.reset(); refundValidation.reset(); }, [sheet]);

  async function refresh() {
    if (!id || !user) return;
    const currentUser = user;
    setLoading(true);
    try {
      const loaded = await apiRequest<SaleResponse>(`/api/sales/${id}`);
      cacheSale(currentUser.id, loaded);
      setSale(loaded);
    } catch (caught) {
      if (caught instanceof ApiError) {
        if ([401, 403, 404].includes(caught.status)) deleteCachedSale(currentUser.id, id);
        setSale(null);
        setError(errorText(caught));
      } else {
        const cached = readCachedSale(currentUser.id, id);
        if (cached) {
          setSale(cached);
           setError(null);
           toast.showError(caught);
        } else { setError(errorText(caught)); toast.showError(caught); }
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (id && user) void refresh(); }, [id, user]);

  const shop = useMemo(() => sale ? snapshotShop(shops.find((candidate) => candidate.id === sale.shop_id) ?? shops[0] ?? snapshotShop({ id: sale.shop_id } as PublicShop, sale), sale) : null, [sale, shops]);

  function applySale(next: SaleResponse): void {
    if (!user) return;
    cacheSale(user.id, next);
    setSale(next);
  }

  async function collectBalance(payment: PaymentPayload): Promise<PaymentSubmissionResult> {
    if (!sale || !user) return "rejected";
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/payments`, "POST", payment));
      toast.show("Payment saved");
      return "saved";
    } catch (caught) { if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) { deleteCachedSale(user.id, sale.id); setSale(null); } setError(caught instanceof ApiError && caught.fields ? errorText(caught) : null); toast.showError(caught); return caught instanceof ApiError ? "rejected" : "retry"; } finally { setBusy(false); }
  }

  async function cancel() {
    if (!sale || !user || busy) return;
    const input = cancelValidation.validate();
    if (!input) return;
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/cancel`, "POST", input));
      setSheet(null);
      setCancelReason("");
      toast.show("Sale cancelled");
    } catch (caught) { cancelValidation.acceptServerError(caught); if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) { deleteCachedSale(user.id, sale.id); setSale(null); } setError(caught instanceof ApiError && caught.fields ? errorText(caught) : null); toast.showError(caught); } finally { setBusy(false); }
  }

  async function refund() {
    if (!sale || !user || busy) return;
    const input = refundValidation.validate();
    if (!input) return;
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/refund`, "POST", input));
      setSheet(null);
      setRefundAmount("");
      setRefundReason(""); setRefundRef(""); setRefundId(crypto.randomUUID());
      toast.show("Payment refunded");
    } catch (caught) { refundValidation.acceptServerError(caught); if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) { deleteCachedSale(user.id, sale.id); setSale(null); } setError(caught instanceof ApiError && caught.fields ? errorText(caught) : null); toast.showError(caught); } finally { setBusy(false); }
  }

  if (loading || !sale || !shop || !user) return <main className="mx-auto max-w-3xl px-5 py-12 text-sm text-muted">{error ?? "Loading sale…"}</main>;

  return <Page width="form" className="py-8 pb-14 sm:py-12">
    <div className="flex flex-wrap items-center justify-between gap-3"><Button variant="ghost" type="button" onClick={() => navigate(-1)}>Back</Button><Button variant="secondary" type="button" onClick={() => navigate(`/invoice/${sale.id}`)}>Print / Save PDF</Button></div>
     <div className="mt-5 flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-muted">{shop.name}</p><h1 className="mt-1 font-display text-3xl font-bold tracking-tight">{sale.invoice_no}</h1><p className="mt-2 text-sm text-muted">{sale.customer_snapshot.name} · {sale.customer_snapshot.phone}</p><p className="mt-1 text-sm text-muted">Billed by: {sale.shop_snapshot.billed_by ?? "Unknown"}</p></div>{statusBadge(sale.payment_status)}</div>
     <section className="mt-8 rounded-token border border-border bg-surface p-6"><h2 className="text-lg font-semibold">Items</h2><div className="mt-4 divide-y divide-border">{sale.items.map((item) => <div className="flex justify-between gap-4 py-3 text-sm" key={item.id}><div><p className="font-medium">{item.category_name} × {item.qty}</p>{item.name !== item.category_name ? <p className="text-xs text-muted">{item.name}</p> : null}{lensNameForItem(item) ? <p className="text-xs text-muted">{lensNameForItem(item)}</p> : null}</div><span className="font-medium">{formatINR(item.line_total_paise)}</span></div>)}</div><div className="mt-4 flex justify-between border-t border-border pt-4"><span className="font-medium">Total</span><span className="text-lg font-semibold">{formatINR(sale.total_paise)}</span></div>{sale.discount_paise > 0 ? <p className="mt-2 text-right text-sm text-muted">Discount {formatINR(sale.discount_paise)}</p> : null}</section>
     <section className="mt-6 rounded-token border border-rule bg-surface p-6"><div className="flex items-center justify-between gap-4"><h2 className="font-display text-xl font-bold">Payments</h2><div className="text-right text-sm"><p className="text-muted">Paid {formatINR(sale.paid_paise)}</p><p className="font-semibold">Balance {formatINR(sale.balance_paise)}</p></div></div><div className="mt-4 divide-y divide-rule">{sale.payments.length === 0 ? <p className="py-3 text-sm text-muted">No payments recorded.</p> : sale.payments.map((payment) => <div className="flex items-center justify-between gap-4 py-3 text-sm" key={payment.id}><div><p className="font-medium capitalize">{payment.kind} · {payment.method.toUpperCase()}</p><p className="text-xs text-muted">{displayDate(payment.received_at)} · Received by: {payment.received_by}{payment.upi_ref ? ` · UTR ${payment.upi_ref}` : ""}</p></div><span className="font-medium text-fg">{payment.kind === "refund" ? "−" : "+"}{formatINR(payment.amount_paise)}</span></div>)}</div>{sale.status === "active" && sale.balance_paise > 0 ? <div className="mt-5 border-t border-rule pt-5"><h3 className="font-medium">Collect balance</h3><PaymentPanel key={`${sale.id}-${sale.balance_paise}`} shop={shop} totalPaise={sale.balance_paise} defaultAmountPaise={sale.balance_paise} fixedAmount isAdmin={user?.role === "admin"} busy={busy} error={error} pendingKey={paymentCacheKey("balance", user.id, sale.shop_id, sale.id)} invoiceNote={sale.invoice_no} onConfirm={collectBalance} confirmLabel="Record cash payment" /></div> : null}</section>
    {sale.status === "cancelled" && sale.cancel_reason ? <p className="mt-5 rounded-token bg-muted/10 px-4 py-3 text-sm text-muted">Cancellation reason: {sale.cancel_reason}</p> : null}
    {user?.role === "admin" && sale.status === "active" ? <section className="mt-6 flex flex-wrap gap-3"><Button variant="danger" type="button" onClick={() => setSheet("cancel")}>Cancel sale</Button><Button variant="secondary" type="button" onClick={() => setSheet("refund")}>Refund payment</Button></section> : null}
    {sheet ? <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center"><section className="w-full max-w-md rounded-token border border-border bg-surface p-6" role="dialog" aria-modal="true"><div className="flex items-center justify-between gap-4"><h2 className="text-xl font-semibold">{sheet === "cancel" ? "Cancel sale" : "Refund payment"}</h2><Button className="min-w-11" variant="ghost" type="button" disabled={busy} onClick={() => setSheet(null)} aria-label="Close">×</Button></div>
      {sheet === "cancel" ? <form {...cancelValidation.formProps} className="mt-3 space-y-5" onSubmit={(event) => { event.preventDefault(); void cancel(); }}>
        <p className="text-sm text-muted">The invoice number stays reserved and the sale will be marked Cancelled.</p>
        <Textarea {...cancelValidation.field("reason")} label="Reason" required maxLength={500} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}<Button className="w-full" variant="danger" type="submit" loading={busy}>Confirm cancellation</Button>
      </form> : <form {...refundValidation.formProps} className="mt-3 space-y-5" onSubmit={(event) => { event.preventDefault(); void refund(); }}>
        <p className="text-sm text-muted">Current paid amount: {formatINR(sale.paid_paise)}.</p>
        <Input {...refundValidation.field("amount_paise")} label="Refund amount (₹)" inputMode="decimal" type="text" maxLength={32} value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} />
        <SegmentedControl label="Refund method" value={refundMethod} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }]} onChange={setRefundMethod} />
        {refundMethod === "upi" ? <Input {...refundValidation.field("upi_ref")} label="UPI reference (optional)" maxLength={12} value={refundRef} onChange={(event) => setRefundRef(event.target.value)} /> : null}
        <Textarea {...refundValidation.field("note")} label="Refund reason" required maxLength={500} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} />
        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}<div className="flex justify-end gap-3"><Button variant="secondary" type="button" disabled={busy} onClick={() => setSheet(null)}>Close</Button><Button variant="primary" type="submit" loading={busy}>Confirm refund</Button></div>
      </form>}
    </section></div> : null}
  </Page>;
}
