import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { rupeeTextSchema, type PaymentInput, type PublicShop } from "../../../shared/schemas";
import { buildUpiLink } from "../../../shared/upi";
import { formatINR, paiseToRupees } from "../../../shared/money";
import { BottomBar, Button, Input, SegmentedControl, useToast } from "./ui";
import { useSchemaForm } from "../hooks/useSchemaForm";
import { paymentTextFormSchema } from "../lib/form-schemas";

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
  onBack?: () => void;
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
  onSkip, onBack, confirmLabel = "Record cash payment", sticky = false }: PaymentPanelProps) {
  const [draft, setDraft] = useState<PaymentDraft>(() => initialDraft ?? {
    mode: defaultAmountPaise === totalPaise ? "full" : "advance", method: "cash", amountText: paiseToRupees(defaultAmountPaise), upiRef: ""
  });
  const [paymentId, setPaymentId] = useState(() => crypto.randomUUID());
  const [savedPayment, setSavedPayment] = useState<PaymentPayload | null>(() => readPendingPayment(pendingKey));
  const [localError, setLocalError] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrReady, setQrReady] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const confirmLock = useRef(false);
  const formId = useId();
  const confirmedPayment = pending ?? savedPayment;
  const locked = busy || submitting || Boolean(confirmedPayment);
  const method = confirmedPayment?.method ?? draft.method;
  const amountText = confirmedPayment ? paiseToRupees(confirmedPayment.amount_paise) : draft.mode === "full" || fixedAmount ? paiseToRupees(totalPaise) : draft.amountText;
  const parsedAmount = rupeeTextSchema.safeParse(amountText);
  const amountPaise = parsedAmount.success ? parsedAmount.data : null;
  const formSchema = paymentTextFormSchema(Boolean(onSkip))
    .refine((value) => value.amount_paise <= totalPaise, { path: ["amount_paise"], message: `Amount cannot exceed ${formatINR(totalPaise)}` });
  const validation = useSchemaForm(formSchema, { id: confirmedPayment?.id ?? paymentId, method, amount_paise: amountText, upi_ref: method === "upi" ? (confirmedPayment?.upi_ref ?? draft.upiRef).trim() || null : null });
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
    if (busy || submitting || confirmLock.current) return;
    confirmLock.current = true;
    setSubmitting(true);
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
      const input = validation.validate();
      if (!input) return;
      if (zeroAdvance) { onSkip?.(); return; }
      if (amountPaise === null || amountPaise <= 0 || (method === "upi" && (!upiLink || qrReady !== upiLink))) return;
      const payment = input satisfies PaymentPayload;
      try { if (pendingKey) window.localStorage.setItem(pendingKey, JSON.stringify(payment)); }
      catch { setLocalError("Device storage is unavailable. Enable local storage before recording this payment."); toast.show("Something went wrong. Try again."); return; }
      setSavedPayment(payment);
      const result = await onConfirm(payment);
      if (result === "saved" || result === "rejected") {
        clearPendingPayment(pendingKey);
        setSavedPayment(null);
      }
      if (result === "rejected") setLocalError("This payment was not recorded. Correct the amount or check the server message.");
    } finally { confirmLock.current = false; setSubmitting(false); }
  }

  const qrPending = validAmount && !zeroAdvance && method === "upi" && (!upiLink || qrReady !== upiLink);
  const label = confirmedPayment ? "Retry" : zeroAdvance ? (error ? "Retry" : "Save as unpaid") : method === "upi" ? "Payment received" : confirmLabel;
  return <form {...validation.formProps} id={formId} className="mt-6 space-y-5" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
    <fieldset disabled={locked} className="space-y-5 disabled:opacity-70">
      {!fixedAmount ? <SegmentedControl label="Payment amount" value={draft.mode} options={[{ value: "full", label: "Full" }, { value: "advance", label: "Advance" }]} onChange={(mode) => update({ mode, amountText: mode === "full" ? paiseToRupees(totalPaise) : "" })} /> : null}
      <SegmentedControl label="Payment method" value={method} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI", disabled: !hasUpi && !isAdmin }]} onChange={(value) => update({ method: value })} />
      {!hasUpi ? <p className="text-sm text-muted">{isAdmin ? <>Add UPI ID in <Link className="font-medium text-accent underline" to="/settings">Settings</Link> to accept UPI.</> : "UPI is unavailable for this shop. Ask an admin to add its UPI ID in Settings."}</p> : null}
      <Input {...validation.field("amount_paise")} label="Amount (₹)" inputMode="decimal" maxLength={32} type="text" readOnly={fixedAmount || draft.mode === "full"} value={amountText} onChange={(event) => update({ amountText: event.target.value })} />
      <div className="rounded-token border border-border bg-bg/50 p-4 text-sm" aria-live="polite"><div className="flex justify-between gap-4"><span className="text-muted">{fixedAmount ? "Balance to collect" : "Sale total"}</span><span>{formatINR(totalPaise)}</span></div><div className="mt-2 flex justify-between gap-4"><span className="text-muted">Balance after payment</span><span className="font-semibold">{validAmount ? formatINR(totalPaise - amountPaise!) : "—"}</span></div></div>
       {method === "upi" && hasUpi ? <div className="upi-qr-panel mt-5 text-center">{upiLink ? <><p className="font-display text-4xl font-bold tabular-nums">{formatINR(amountPaise!)}</p><p className="mt-2 font-semibold">{payeeName}</p><div className="upi-qr-tile mx-auto mt-4"><canvas key={upiLink} className={`mx-auto max-w-full ${qrReady === upiLink ? "visible" : "invisible"}`} ref={canvasRef} aria-label={`UPI QR for ${formatINR(amountPaise!)} to ${payeeName}`} /></div><p className="mt-3 break-all text-sm text-muted">{shop.upi_vpa}</p><p className="mt-2 text-sm text-muted">Ask the customer to scan, then confirm below.</p></> : <p className="text-sm text-muted">Enter a positive amount within the balance to show the QR.</p>}{qrError ? <p className="mt-3 text-sm text-danger" role="alert">{qrError}</p> : null}</div> : null}
       {method === "upi" && hasUpi ? <Input {...validation.field("upi_ref")} label={<>UPI reference <span className="font-normal text-muted">(optional, 4–12 letters or digits)</span></>} controlSize="sm" maxLength={12} value={confirmedPayment?.upi_ref ?? draft.upiRef} onChange={(event) => update({ upiRef: event.target.value })} /> : null}
    </fieldset>
    {error || localError || confirmedPayment ? <p className="rounded-token border border-border bg-bg p-4 text-sm" role="alert">{error ?? localError ?? "A confirmed payment is waiting for a server response. Retry to check and finish it."}</p> : null}
      {sticky ? <BottomBar label="Total" value={formatINR(totalPaise)} action={<div className="flex items-center gap-2">{onBack ? <Button variant="secondary" type="button" disabled={locked} onClick={onBack}>Back</Button> : null}<Button variant="primary" type="submit" disabled={busy || submitting || (!confirmedPayment && qrPending)} loading={busy || submitting}>{label}</Button></div>} /> : <div className="flex flex-wrap gap-3">{onSkip ? <Button variant="secondary" type="button" disabled={locked} onClick={onSkip}>Save unpaid</Button> : null}<Button variant="primary" type="submit" disabled={busy || submitting || (!confirmedPayment && qrPending)} loading={busy || submitting}>{label}</Button></div>}
  </form>;
}
