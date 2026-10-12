import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import type { PaymentInput, PublicShop } from "../../../shared/schemas";
import { buildUpiLink } from "../../../shared/upi";
import { formatINR, paiseToRupees, rupeesToPaise } from "../../../shared/money";

export type PaymentPayload = PaymentInput;
export type PaymentSubmissionResult = "saved" | "retry" | "rejected";
export interface PaymentDraft {
  mode: "full" | "advance";
  method: "cash" | "upi";
  amountText: string;
  upiRef: string;
}

interface PaymentPanelProps {
  shop: PublicShop;
  totalPaise: number;
  invoiceNote: string;
  pendingKey?: string;
  defaultAmountPaise?: number;
  fixedAmount?: boolean;
  isAdmin: boolean;
  busy?: boolean;
  pending?: PaymentPayload | null;
  error?: string | null;
  initialDraft?: PaymentDraft;
  onDraftChange?: (draft: PaymentDraft) => void;
  onConfirm: (payment: PaymentPayload) => Promise<PaymentSubmissionResult>;
  onSkip?: () => void;
  confirmLabel?: string;
  sticky?: boolean;
}

function readPendingPayment(key: string | undefined): PaymentPayload | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return null;
    const payment = parsed as Partial<PaymentPayload>;
    const amount = payment.amount_paise;
    if (typeof payment.id !== "string" || (payment.method !== "cash" && payment.method !== "upi") || typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) return null;
    return { id: payment.id, method: payment.method, amount_paise: amount, upi_ref: payment.upi_ref ?? null };
  } catch { return null; }
}

function clearPendingPayment(key: string | undefined): void {
  try { if (key) window.localStorage.removeItem(key); } catch { /* Keep the UUID in memory for a safe retry. */ }
}

export function PaymentPanel({ shop, totalPaise, invoiceNote, fixedAmount = false, isAdmin,
  pendingKey, defaultAmountPaise = totalPaise, busy = false, pending = null, error = null, initialDraft, onDraftChange, onConfirm,
  onSkip, confirmLabel = "Record cash payment", sticky = false }: PaymentPanelProps) {
  const [draft, setDraft] = useState<PaymentDraft>(() => initialDraft ?? {
    mode: defaultAmountPaise === totalPaise ? "full" : "advance", method: "cash", amountText: paiseToRupees(defaultAmountPaise), upiRef: ""
  });
  const [paymentId, setPaymentId] = useState(() => crypto.randomUUID());
  const [savedPayment, setSavedPayment] = useState<PaymentPayload | null>(() => readPendingPayment(pendingKey));
  const [localError, setLocalError] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrReady, setQrReady] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const confirmLock = useRef(false);
  const formId = useId();
  const confirmedPayment = pending ?? savedPayment;
  const locked = busy || Boolean(confirmedPayment);
  const method = confirmedPayment?.method ?? draft.method;
  let amountPaise: number | null = null;
  try { amountPaise = confirmedPayment?.amount_paise ?? (draft.mode === "full" || fixedAmount ? totalPaise : rupeesToPaise(draft.amountText)); } catch { /* Invalid input is displayed below. */ }
  const validAmount = amountPaise !== null && amountPaise >= 0 && amountPaise <= totalPaise;
  const zeroAdvance = validAmount && amountPaise === 0 && Boolean(onSkip);
  const hasUpi = Boolean(shop.upi_vpa?.trim());
  const payeeName = shop.upi_payee_name?.trim() || shop.name;
  const upiLink = useMemo(() => method === "upi" && hasUpi && amountPaise !== null && amountPaise > 0 && amountPaise <= totalPaise
    ? buildUpiLink({ vpa: shop.upi_vpa!, name: payeeName, amountPaise, note: invoiceNote }) : null,
  [method, hasUpi, amountPaise, totalPaise, shop.upi_vpa, payeeName, invoiceNote]);

  useEffect(() => {
    let cancelled = false;
    setQrReady(null); setQrError(null);
    if (canvasRef.current && upiLink) {
      // A four-module quiet zone and black-on-white rendering stay scannable in dark mode.
      void QRCode.toCanvas(canvasRef.current, upiLink, { width: 300, margin: 4, errorCorrectionLevel: "M" })
        .then(() => { if (!cancelled) setQrReady(upiLink); })
        .catch(() => { if (!cancelled) setQrError("Could not draw the QR. Switch to Cash or try UPI again."); });
    }
    return () => { cancelled = true; };
  }, [upiLink]);

  function update(patch: Partial<PaymentDraft>) {
    if (locked) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    setLocalError(null);
    if (patch.mode !== undefined || patch.method !== undefined || patch.amountText !== undefined) setPaymentId(crypto.randomUUID());
    onDraftChange?.(next);
  }

  async function confirm() {
    if (busy || confirmLock.current) return;
    confirmLock.current = true;
    try {
      if (confirmedPayment) {
        const result = await onConfirm(confirmedPayment);
        if (result === "saved" || result === "rejected") {
          clearPendingPayment(pendingKey);
          setSavedPayment(null);
        }
        if (result === "rejected") setLocalError("This payment was not recorded. Correct the amount or check the server message.");
        return;
      }
      if (!validAmount) return;
      if (zeroAdvance) { onSkip?.(); return; }
      if (amountPaise === null || amountPaise <= 0 || (method === "upi" && (!upiLink || qrReady !== upiLink))) return;
      const payment = { id: paymentId, method, amount_paise: amountPaise, upi_ref: method === "upi" ? draft.upiRef.trim() || null : null } satisfies PaymentPayload;
      try { if (pendingKey) window.localStorage.setItem(pendingKey, JSON.stringify(payment)); }
      catch { setLocalError("Device storage is unavailable. Enable local storage before recording this payment."); return; }
      setSavedPayment(payment);
      const result = await onConfirm(payment);
      if (result === "saved" || result === "rejected") {
        clearPendingPayment(pendingKey);
        setSavedPayment(null);
      }
      if (result === "rejected") setLocalError("This payment was not recorded. Correct the amount or check the server message.");
    } finally { confirmLock.current = false; }
  }

  const canConfirm = confirmedPayment || (validAmount && (zeroAdvance || (amountPaise! > 0 && (method === "cash" || (upiLink && qrReady === upiLink)))));
  const label = confirmedPayment ? "Retry" : zeroAdvance ? "Save as unpaid" : method === "upi" ? "Payment received" : confirmLabel;
  return <form id={formId} className="mt-6 space-y-5" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
    <fieldset disabled={locked} className="space-y-5 disabled:opacity-70">
      {!fixedAmount ? <div><p className="text-sm font-medium">Payment amount</p><div className="mt-2 grid grid-cols-2 gap-2 rounded-token bg-bg p-1" role="group" aria-label="Payment amount">
        {(["full", "advance"] as const).map((mode) => <button key={mode} type="button" aria-pressed={draft.mode === mode} className={`min-h-11 rounded-token px-4 text-sm font-medium ${draft.mode === mode ? "bg-surface shadow-soft" : "text-muted"}`} onClick={() => update({ mode, amountText: mode === "full" ? paiseToRupees(totalPaise) : "" })}>{mode === "full" ? "Full" : "Advance"}</button>)}
      </div></div> : null}
      <div><p className="text-sm font-medium">Payment method</p><div className="mt-2 grid grid-cols-2 gap-2 rounded-token bg-bg p-1" role="group" aria-label="Payment method">
        {(["cash", "upi"] as const).map((value) => <button key={value} type="button" aria-pressed={method === value} disabled={value === "upi" && !hasUpi && !isAdmin} className={`min-h-11 rounded-token px-4 text-sm font-medium disabled:opacity-50 ${method === value ? "bg-surface shadow-soft" : "text-muted"}`} onClick={() => update({ method: value })}>{value === "cash" ? "Cash" : "UPI"}</button>)}
      </div></div>
      {!hasUpi ? <p className="text-sm text-muted">{isAdmin ? <>Add UPI ID in <Link className="font-medium text-accent underline" to="/settings">Settings</Link> to accept UPI.</> : "UPI is unavailable for this shop. Ask an admin to add its UPI ID in Settings."}</p> : null}
      <label className="block text-sm font-medium">Amount (₹)<input className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-3 text-lg" inputMode="decimal" type="text" readOnly={fixedAmount || draft.mode === "full"} value={confirmedPayment ? paiseToRupees(confirmedPayment.amount_paise) : fixedAmount || draft.mode === "full" ? paiseToRupees(totalPaise) : draft.amountText} onChange={(event) => update({ amountText: event.target.value })} /></label>
      {!validAmount ? <p className="text-sm text-danger" role="alert">Enter an amount from ₹0.00 to {formatINR(totalPaise)} with at most two decimals.</p> : null}
      <div className="rounded-token border border-border bg-bg/50 p-4 text-sm" aria-live="polite"><div className="flex justify-between gap-4"><span className="text-muted">{fixedAmount ? "Balance to collect" : "Sale total"}</span><span>{formatINR(totalPaise)}</span></div><div className="mt-2 flex justify-between gap-4"><span className="text-muted">Balance after payment</span><span className="font-semibold">{validAmount ? formatINR(totalPaise - amountPaise!) : "—"}</span></div></div>
      {method === "upi" && hasUpi ? <div className="rounded-token border border-border bg-bg/50 p-5 text-center">{upiLink ? <><p className="text-2xl font-semibold">{formatINR(amountPaise!)}</p><p className="mt-2 font-medium">{payeeName}</p><canvas key={upiLink} className={`mx-auto mt-4 max-w-full ${qrReady === upiLink ? "visible" : "invisible"}`} ref={canvasRef} aria-label={`UPI QR for ${formatINR(amountPaise!)} to ${payeeName}`} /><p className="mt-3 break-all text-sm text-muted">{shop.upi_vpa}</p><p className="mt-2 text-xs text-muted">Confirm below only after checking that payment was received.</p></> : <p className="text-sm text-muted">Enter a positive amount within the balance to show the QR.</p>}{qrError ? <p className="mt-3 text-sm text-danger" role="alert">{qrError}</p> : null}</div> : null}
      {method === "upi" && hasUpi ? <label className="block text-sm font-medium">UPI reference <span className="font-normal text-muted">(optional last UTR digits)</span><input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" maxLength={80} value={confirmedPayment?.upi_ref ?? draft.upiRef} onChange={(event) => update({ upiRef: event.target.value })} /></label> : null}
    </fieldset>
    {error || localError || confirmedPayment ? <p className="rounded-token border border-border bg-bg p-4 text-sm" role="alert">{error ?? localError ?? "A confirmed payment is waiting for a server response. Retry to check and finish it."}</p> : null}
    <div className={sticky ? "fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-surface/95 px-5 py-4 shadow-soft backdrop-blur" : ""}>
      <div className={sticky ? "mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3" : "flex flex-wrap gap-3"}>
        {sticky ? <div><p className="text-xs text-muted">Total</p><p className="text-xl font-semibold">{formatINR(totalPaise)}</p></div> : null}
        {onSkip ? <button className="min-h-12 rounded-token border border-border px-4 text-sm font-medium disabled:opacity-50" type="button" disabled={locked} onClick={onSkip}>Save unpaid</button> : null}
        <button className="min-h-12 rounded-token bg-accent px-5 font-medium text-accent-contrast disabled:opacity-50" type="submit" disabled={busy || !canConfirm}>{busy ? "Saving…" : label}</button>
      </div>
    </div>
  </form>;
}
