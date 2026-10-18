import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatINR, rupeesToPaise } from "../../../shared/money";
import type { PublicShop } from "../../../shared/schemas";
import { PaymentPanel, type PaymentPayload, type PaymentSubmissionResult } from "../components/PaymentPanel";
import { useAuth } from "../auth/AuthContext";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { cacheSale, deleteCachedSale, lensNameForItem, paymentCacheKey, readCachedSale, type SaleResponse } from "../lib/sales";
import { Badge, Button, Input, Page, SegmentedControl, Textarea } from "../components/ui";

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : "Unable to reach the Worker. Please try again.";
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
  const [sale, setSale] = useState<SaleResponse | null>(null);
  const [loading, setLoading] = useState(() => !sale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"cancel" | "refund" | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<"cash" | "upi">("cash");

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
        setError(caught.status === 403 ? "You do not have access to this sale." : caught.status === 404 ? "This sale was not found." : caught.message);
      } else {
        const cached = readCachedSale(currentUser.id, id);
        if (cached) {
          setSale(cached);
          setError("Offline copy · values are from the saved sale snapshot");
        } else setError(errorText(caught));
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
      return "saved";
    } catch (caught) { if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) { deleteCachedSale(user.id, sale.id); setSale(null); } setError(errorText(caught)); return caught instanceof ApiError ? "rejected" : "retry"; } finally { setBusy(false); }
  }

  async function cancel() {
    if (!sale || !user || !cancelReason.trim()) return;
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/cancel`, "POST", { reason: cancelReason.trim() }));
      setSheet(null);
      setCancelReason("");
    } catch (caught) { if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) { deleteCachedSale(user.id, sale.id); setSale(null); } setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function refund() {
    if (!sale || !user) return;
    let amountPaise: number;
    try {
      amountPaise = rupeesToPaise(refundAmount);
    } catch {
      setError("Enter a valid refund amount.");
      return;
    }
    if (amountPaise <= 0) { setError("Enter a valid refund amount."); return; }
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/refund`, "POST", { id: crypto.randomUUID(), method: refundMethod, amount_paise: amountPaise }));
      setSheet(null);
      setRefundAmount("");
    } catch (caught) { if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) { deleteCachedSale(user.id, sale.id); setSale(null); } setError(errorText(caught)); } finally { setBusy(false); }
  }

  if (loading || !sale || !shop || !user) return <main className="mx-auto max-w-3xl px-5 py-12 text-sm text-muted">{error ?? "Loading sale…"}</main>;

  return <Page width="form" className="py-8 pb-14 sm:py-12">
    <div className="flex flex-wrap items-center justify-between gap-3"><Button variant="ghost" type="button" onClick={() => navigate(-1)}>Back</Button><Button variant="secondary" type="button" onClick={() => navigate(`/invoice/${sale.id}`)}>Print / Save PDF</Button></div>
     <div className="mt-5 flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-muted">{shop.name}</p><h1 className="mt-1 font-display text-3xl font-bold tracking-tight">{sale.invoice_no}</h1><p className="mt-2 text-sm text-muted">{sale.customer_snapshot.name} · {sale.customer_snapshot.phone}</p><p className="mt-1 text-sm text-muted">Billed by: {sale.shop_snapshot.billed_by ?? "Unknown"}</p></div>{statusBadge(sale.payment_status)}</div>
    {error ? <p className="mt-5 rounded-token bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
     <section className="mt-8 rounded-token border border-border bg-surface p-6"><h2 className="text-lg font-semibold">Items</h2><div className="mt-4 divide-y divide-border">{sale.items.map((item) => <div className="flex justify-between gap-4 py-3 text-sm" key={item.id}><div><p className="font-medium">{item.category_name} × {item.qty}</p>{item.name !== item.category_name ? <p className="text-xs text-muted">{item.name}</p> : null}<p className="text-xs text-muted">{item.category_name}{lensNameForItem(item) ? ` · ${lensNameForItem(item)}` : ""}</p></div><span className="font-medium">{formatINR(item.line_total_paise)}</span></div>)}</div><div className="mt-4 flex justify-between border-t border-border pt-4"><span className="font-medium">Total</span><span className="text-lg font-semibold">{formatINR(sale.total_paise)}</span></div>{sale.discount_paise > 0 ? <p className="mt-2 text-right text-sm text-muted">Discount {formatINR(sale.discount_paise)}</p> : null}</section>
     <section className="mt-6 rounded-token border border-rule bg-surface p-6"><div className="flex items-center justify-between gap-4"><h2 className="font-display text-xl font-bold">Payments</h2><div className="text-right text-sm"><p className="text-muted">Paid {formatINR(sale.paid_paise)}</p><p className="font-semibold">Balance {formatINR(sale.balance_paise)}</p></div></div><div className="mt-4 divide-y divide-rule">{sale.payments.length === 0 ? <p className="py-3 text-sm text-muted">No payments recorded.</p> : sale.payments.map((payment) => <div className="flex items-center justify-between gap-4 py-3 text-sm" key={payment.id}><div><p className="font-medium capitalize">{payment.kind} · {payment.method.toUpperCase()}</p><p className="text-xs text-muted">{displayDate(payment.received_at)} · Received by: {payment.received_by}{payment.upi_ref ? ` · UTR ${payment.upi_ref}` : ""}</p></div><span className="font-medium text-fg">{payment.kind === "refund" ? "−" : "+"}{formatINR(payment.amount_paise)}</span></div>)}</div>{sale.status === "active" && sale.balance_paise > 0 ? <div className="mt-5 border-t border-rule pt-5"><h3 className="font-medium">Collect balance</h3><PaymentPanel key={`${sale.id}-${sale.balance_paise}`} shop={shop} totalPaise={sale.balance_paise} defaultAmountPaise={sale.balance_paise} fixedAmount isAdmin={user?.role === "admin"} busy={busy} error={error} pendingKey={paymentCacheKey("balance", user.id, sale.shop_id, sale.id)} invoiceNote={sale.invoice_no} onConfirm={collectBalance} confirmLabel="Record cash payment" /></div> : null}</section>
    {sale.status === "cancelled" && sale.cancel_reason ? <p className="mt-5 rounded-token bg-muted/10 px-4 py-3 text-sm text-muted">Cancellation reason: {sale.cancel_reason}</p> : null}
    {user?.role === "admin" && sale.status === "active" ? <section className="mt-6 flex flex-wrap gap-3"><Button variant="danger" type="button" onClick={() => setSheet("cancel")}>Cancel sale</Button><Button variant="secondary" type="button" onClick={() => setSheet("refund")}>Refund payment</Button></section> : null}
    {sheet ? <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center"><section className="w-full max-w-md rounded-token border border-border bg-surface p-6" role="dialog" aria-modal="true"><div className="flex items-center justify-between gap-4"><h2 className="text-xl font-semibold">{sheet === "cancel" ? "Cancel sale" : "Refund payment"}</h2><Button className="min-w-11" variant="ghost" type="button" onClick={() => setSheet(null)} aria-label="Close">×</Button></div>{sheet === "cancel" ? <><p className="mt-3 text-sm text-muted">The invoice number stays reserved and the sale will be marked Cancelled.</p><Textarea className="mt-5" label="Reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} /><Button className="mt-5 w-full" variant="danger" type="button" disabled={busy || !cancelReason.trim()} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Confirm cancellation"}</Button></> : <><p className="mt-3 text-sm text-muted">Current paid amount: {formatINR(sale.paid_paise)}.</p><Input className="mt-5" label="Refund amount (₹)" inputMode="decimal" type="number" min="0.01" step="0.01" value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} /><SegmentedControl className="mt-4" label="Refund method" value={refundMethod} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }]} onChange={setRefundMethod} /><div className="mt-5 flex justify-end gap-3"><Button variant="secondary" type="button" onClick={() => setSheet(null)}>Close</Button><Button variant="primary" type="button" disabled={busy} onClick={() => void refund()}>{busy ? "Refunding…" : "Confirm refund"}</Button></div></>}</section></div> : null}
  </Page>;
}
