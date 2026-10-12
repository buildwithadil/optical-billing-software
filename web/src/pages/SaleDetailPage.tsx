import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatINR, rupeesToPaise } from "../../../shared/money";
import type { PublicShop } from "../../../shared/schemas";
import { PaymentPanel, type PaymentPayload, type PaymentSubmissionResult } from "../components/PaymentPanel";
import { useAuth } from "../auth/AuthContext";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { cacheSale, readCachedSale, type SaleResponse } from "../lib/sales";

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : "Unable to reach the Worker. Please try again.";
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

function statusClass(status: SaleResponse["payment_status"]): string {
  if (status === "Paid") return "bg-success/10 text-success";
  if (status === "Cancelled") return "bg-muted/15 text-muted";
  return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
}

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
  const [sale, setSale] = useState<SaleResponse | null>(() => id ? readCachedSale(id) : null);
  const [loading, setLoading] = useState(() => !sale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"cancel" | "refund" | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<"cash" | "upi">("cash");

  async function refresh() {
    if (!id) return;
    setLoading(true);
    try {
      const loaded = await apiRequest<SaleResponse>(`/api/sales/${id}`);
      cacheSale(loaded);
      setSale(loaded);
    } catch (caught) {
      const cached = readCachedSale(id);
      if (cached) {
        setSale(cached);
        setError("Offline copy · values are from the saved sale snapshot");
      } else setError(errorText(caught));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, [id]);

  const shop = useMemo(() => sale ? snapshotShop(shops.find((candidate) => candidate.id === sale.shop_id) ?? shops[0] ?? snapshotShop({ id: sale.shop_id } as PublicShop, sale), sale) : null, [sale, shops]);

  function applySale(next: SaleResponse): void {
    cacheSale(next);
    setSale(next);
  }

  async function collectBalance(payment: PaymentPayload): Promise<PaymentSubmissionResult> {
    if (!sale) return "rejected";
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/payments`, "POST", payment));
      return "saved";
    } catch (caught) { setError(errorText(caught)); return caught instanceof ApiError ? "rejected" : "retry"; } finally { setBusy(false); }
  }

  async function cancel() {
    if (!sale || !cancelReason.trim()) return;
    setBusy(true); setError(null);
    try {
      applySale(await jsonRequest<SaleResponse>(`/api/sales/${sale.id}/cancel`, "POST", { reason: cancelReason.trim() }));
      setSheet(null);
      setCancelReason("");
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function refund() {
    if (!sale) return;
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
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  if (loading || !sale || !shop) return <main className="mx-auto max-w-3xl px-5 py-12 text-sm text-muted">{error ?? "Loading sale…"}</main>;

  return <main className="mx-auto max-w-3xl px-5 py-8 pb-14 sm:px-8 sm:py-12"><div className="flex flex-wrap items-center justify-between gap-3"><button className="text-sm font-medium text-accent" type="button" onClick={() => navigate(-1)}>← Back</button><button className="min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast" type="button" onClick={() => navigate(`/invoice/${sale.id}`)}>Print / Save PDF</button></div><div className="mt-5 flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-muted">{shop.name}</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">{sale.invoice_no}</h1><p className="mt-2 text-sm text-muted">{sale.customer_snapshot.name} · {sale.customer_snapshot.phone}</p></div><span className={`rounded-full px-3 py-1.5 text-sm font-semibold ${statusClass(sale.payment_status)}`}>{sale.payment_status}</span></div>
    {error ? <p className="mt-5 rounded-token bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
    <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft"><h2 className="text-lg font-semibold">Items</h2><div className="mt-4 divide-y divide-border">{sale.items.map((item) => <div className="flex justify-between gap-4 py-3 text-sm" key={item.id}><div><p className="font-medium">{item.name} × {item.qty}</p><p className="text-xs text-muted">{item.category_name}</p></div><span className="font-medium">{formatINR(item.line_total_paise)}</span></div>)}</div><div className="mt-4 flex justify-between border-t border-border pt-4"><span className="font-medium">Total</span><span className="text-lg font-semibold">{formatINR(sale.total_paise)}</span></div>{sale.discount_paise > 0 ? <p className="mt-2 text-right text-sm text-muted">Discount {formatINR(sale.discount_paise)}</p> : null}</section>
     <section className="mt-6 rounded-token border border-border bg-surface p-6 shadow-soft"><div className="flex items-center justify-between gap-4"><h2 className="text-lg font-semibold">Payments</h2><div className="text-right text-sm"><p className="text-muted">Paid {formatINR(sale.paid_paise)}</p><p className="font-semibold">Balance {formatINR(sale.balance_paise)}</p></div></div><div className="mt-4 divide-y divide-border">{sale.payments.length === 0 ? <p className="py-3 text-sm text-muted">No payments recorded.</p> : sale.payments.map((payment) => <div className="flex items-center justify-between gap-4 py-3 text-sm" key={payment.id}><div><p className="font-medium capitalize">{payment.kind} · {payment.method.toUpperCase()}</p><p className="text-xs text-muted">{displayDate(payment.received_at)} {payment.upi_ref ? `· UTR ${payment.upi_ref}` : ""}</p></div><span className={payment.kind === "refund" ? "font-medium text-danger" : "font-medium text-success"}>{payment.kind === "refund" ? "−" : "+"}{formatINR(payment.amount_paise)}</span></div>)}</div>{sale.status === "active" && sale.balance_paise > 0 ? <div className="mt-5 border-t border-border pt-5"><h3 className="font-medium">Collect balance</h3><PaymentPanel key={`${sale.id}-${sale.balance_paise}`} shop={shop} totalPaise={sale.balance_paise} defaultAmountPaise={sale.balance_paise} fixedAmount isAdmin={user?.role === "admin"} busy={busy} error={error} pendingKey={`optical-pos-balance-payment:${sale.id}`} invoiceNote={sale.invoice_no} onConfirm={collectBalance} confirmLabel="Record cash payment" /></div> : null}</section>
    {sale.status === "cancelled" && sale.cancel_reason ? <p className="mt-5 rounded-token bg-muted/10 px-4 py-3 text-sm text-muted">Cancellation reason: {sale.cancel_reason}</p> : null}
    {user?.role === "admin" && sale.status === "active" ? <section className="mt-6 flex flex-wrap gap-3"><button className="min-h-11 rounded-token border border-danger/40 px-4 text-sm font-medium text-danger hover:bg-danger/10" type="button" onClick={() => setSheet("cancel")}>Cancel sale</button><button className="min-h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => setSheet("refund")}>Refund payment</button></section> : null}
    {sheet ? <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center"><section className="w-full max-w-md rounded-token border border-border bg-surface p-6 shadow-soft" role="dialog" aria-modal="true"><div className="flex items-center justify-between gap-4"><h2 className="text-xl font-semibold">{sheet === "cancel" ? "Cancel sale" : "Refund payment"}</h2><button className="min-h-11 min-w-11 rounded-token border border-border" type="button" onClick={() => setSheet(null)} aria-label="Close">×</button></div>{sheet === "cancel" ? <><p className="mt-3 text-sm text-muted">The invoice number stays reserved and the sale will be marked Cancelled.</p><label className="mt-5 block text-sm font-medium">Reason<textarea className="mt-2 min-h-24 w-full rounded-token border border-border bg-bg p-3" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} /></label><button className="mt-5 min-h-12 w-full rounded-token bg-danger px-5 font-medium text-white disabled:opacity-60" type="button" disabled={busy || !cancelReason.trim()} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Confirm cancellation"}</button></> : <><p className="mt-3 text-sm text-muted">Current paid amount: {formatINR(sale.paid_paise)}.</p><label className="mt-5 block text-sm font-medium">Refund amount (₹)<input className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-3" inputMode="decimal" type="number" min="0.01" step="0.01" value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} /></label><div className="mt-4 grid grid-cols-2 gap-2 rounded-token bg-bg p-1"><button className={`min-h-11 rounded-token text-sm font-medium ${refundMethod === "cash" ? "bg-surface shadow-soft" : "text-muted"}`} type="button" onClick={() => setRefundMethod("cash")}>Cash</button><button className={`min-h-11 rounded-token text-sm font-medium ${refundMethod === "upi" ? "bg-surface shadow-soft" : "text-muted"}`} type="button" onClick={() => setRefundMethod("upi")}>UPI</button></div><button className="mt-5 min-h-12 w-full rounded-token bg-danger px-5 font-medium text-white disabled:opacity-60" type="button" disabled={busy || !refundAmount} onClick={() => void refund()}>{busy ? "Refunding…" : "Confirm refund"}</button></>}</section></div> : null}
  </main>;
}
