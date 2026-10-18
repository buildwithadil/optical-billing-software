import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { categoryListResponseSchema, customerSchema, prescriptionInputSchema, saleDiscountSchema, type Category, type Customer, type PublicShop } from "../../../shared/schemas";
import { calculateSaleTotals, type SaleDiscount, type SaleLineInput } from "../../../shared/totals";
import { formatINR, MAX_QUANTITY, MAX_UNIT_PRICE_PAISE, paiseToRupees, rupeesToPaise } from "../../../shared/money";
import { emptyPrescription, RxForm } from "../components/RxForm";
import { CustomerPicker } from "../components/CustomerPicker";
import { PaymentPanel, type PaymentPayload, type PaymentSubmissionResult } from "../components/PaymentPanel";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { cacheSale, gstRateCacheKey, paymentCacheKey, saleDraftCacheKey, type SaleResponse } from "../lib/sales";
import { validatePrescription, type PrescriptionInput } from "../../../shared/rx";
import { BottomBar, BottomSheet, Button, EmptyState, Input, Page, SegmentedControl, Textarea } from "../components/ui";

type WizardStep = "customer" | "items" | "prescription" | "payment";

interface SaleItemDraft {
  id: string;
  category_id: string | null;
  category_name: string;
  name: string;
  lens_name: string;
  qty: number;
  unit_price_paise: number;
  gst_rate_bp: number;
  hsn: string;
}

interface SaleDraft {
  id: string;
  shop_id: string;
  customer: Customer | null;
  items: SaleItemDraft[];
  prescription_id: string | null;
  prescription: PrescriptionInput | null;
  discount: SaleDiscount;
  notes: string;
}

interface RestoredDraft {
  draft: SaleDraft;
  step: WizardStep;
}

interface ItemEditorState {
  categoryId: string;
  name: string;
  lensName: string;
  priceText: string;
  qtyText: string;
  gstText: string;
  hsn: string;
  moreOpen: boolean;
}

const stepLabels: Array<{ id: WizardStep; label: string }> = [
  { id: "customer", label: "Customer" },
  { id: "items", label: "Items" },
  { id: "prescription", label: "Prescription" },
  { id: "payment", label: "Payment" }
];

function newDraft(shopId: string): SaleDraft {
  return {
    id: crypto.randomUUID(),
    shop_id: shopId,
    customer: null,
    items: [],
    prescription_id: null,
    prescription: null,
    discount: { type: "amount", amount_paise: 0 },
    notes: ""
  };
}

function restoreSaleDraft(value: unknown): SaleDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Partial<SaleDraft>;
  if (typeof candidate.id !== "string" || typeof candidate.shop_id !== "string" || !Array.isArray(candidate.items)) return null;
  const customer = candidate.customer === null ? null : customerSchema.safeParse(candidate.customer);
  if (customer && !customer.success) return null;
  const discount = saleDiscountSchema.safeParse(candidate.discount);
  if (!discount.success || typeof candidate.notes !== "string") return null;
  const prescription = candidate.prescription === null || candidate.prescription === undefined
    ? null
    : prescriptionInputSchema.safeParse(candidate.prescription);
  if (prescription && !prescription.success) return null;
  const items: SaleItemDraft[] = [];
  for (const item of candidate.items) {
    if (typeof item !== "object" || item === null) return null;
    const row = item as Partial<SaleItemDraft>;
    const qty = row.qty;
    const unitPrice = row.unit_price_paise;
    const gstRate = row.gst_rate_bp;
    if (typeof row.id !== "string" || typeof row.category_name !== "string" || !row.category_name.trim() || typeof row.name !== "string" || !row.name.trim()
      || typeof qty !== "number" || !Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QUANTITY
      || typeof unitPrice !== "number" || !Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > MAX_UNIT_PRICE_PAISE
      || typeof gstRate !== "number" || !Number.isSafeInteger(gstRate) || gstRate < 0 || gstRate > 5000) return null;
    items.push({
      id: row.id, category_id: typeof row.category_id === "string" ? row.category_id : null,
      category_name: row.category_name.trim(), name: row.name.trim(),
      lens_name: typeof row.lens_name === "string" ? row.lens_name : "", qty,
      unit_price_paise: unitPrice, gst_rate_bp: gstRate,
      hsn: typeof row.hsn === "string" ? row.hsn : ""
    });
  }
  return {
    id: candidate.id, shop_id: candidate.shop_id, customer: customer && customer.success ? customer.data : null,
    items, prescription_id: typeof candidate.prescription_id === "string" ? candidate.prescription_id : null,
    prescription: prescription && prescription.success ? prescription.data : null,
    discount: discount.data, notes: candidate.notes
  };
}

function readDraft(userId: string, shops: PublicShop[], activeShopId: string): RestoredDraft | null {
  try {
    const raw = window.localStorage.getItem(saleDraftCacheKey(userId, activeShopId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const stored = typeof parsed === "object" && parsed !== null && "draft" in parsed
      ? parsed as { draft?: unknown; step?: WizardStep }
      : { draft: parsed, step: "customer" as WizardStep };
    const restored = restoreSaleDraft(stored.draft);
    if (!restored || restored.shop_id !== activeShopId || !shops.some((shop) => shop.id === restored.shop_id)) return null;
    const validSteps: WizardStep[] = ["customer", "items", "prescription", "payment"];
    return { draft: restored, step: validSteps.includes(stored.step ?? "customer") ? stored.step ?? "customer" : "customer" };
  } catch {
    return null;
  }
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    const fields = error.fields ? Object.values(error.fields).join(" ") : "";
    return fields ? `${error.message}: ${fields}` : error.message;
  }
  return "No connection — your sale is safe on this device";
}

function hasPrescriptionGridValues(value: PrescriptionInput | null): boolean {
  if (!value) return false;
  return [value.r_sph, value.r_cyl, value.r_axis, value.r_add, value.l_sph, value.l_cyl, value.l_axis, value.l_add]
    .some((field) => field !== null && field !== undefined && field !== 0);
}

function isNetworkError(error: unknown): boolean {
  return !(error instanceof ApiError);
}

function percentToBasisPoints(value: string, maxPercent = 100): number | null {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/u.exec(value.trim());
  if (!match) return null;
  const result = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(result) && result >= 0 && result <= maxPercent * 100 ? result : null;
}

function readLastGstRate(userId: string, shopId: string): string {
  try {
    const value = window.localStorage.getItem(gstRateCacheKey(userId, shopId)) ?? "0";
    return percentToBasisPoints(value, 50) === null ? "0" : value;
  } catch { return "0"; }
}

export function SaleWizardPage() {
  const navigate = useNavigate();
  const { shops, user, activeShopId } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [draft, setDraft] = useState<SaleDraft | null>(null);
  const [step, setStep] = useState<WizardStep>("customer");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prescriptionBusy, setPrescriptionBusy] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [lastPayment, setLastPayment] = useState<PaymentPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<unknown>("/api/categories")
      .then((payload) => {
        if (!cancelled) setCategories(categoryListResponseSchema.parse(payload).categories);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorText(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (shops.length === 0 || draft || !activeShopId || !user) return;
    const restored = readDraft(user.id, shops, activeShopId);
    setDraft(restored?.draft ?? newDraft(activeShopId));
    if (restored) setStep(restored.step);
  }, [shops, activeShopId, draft, user]);

  useEffect(() => {
    if (!draft || !user) return;
    try { window.localStorage.setItem(saleDraftCacheKey(user.id, draft.shop_id), JSON.stringify({ draft, step })); } catch { /* Best effort draft persistence. */ }
  }, [draft, step, user]);

  useEffect(() => {
    const markOnline = () => setOnline(true);
    const markOffline = () => setOnline(false);
    window.addEventListener("online", markOnline);
    window.addEventListener("offline", markOffline);
    return () => {
      window.removeEventListener("online", markOnline);
      window.removeEventListener("offline", markOffline);
    };
  }, []);

  const selectedShop = shops.find((shop) => shop.id === activeShopId) ?? null;
  const requiresPrescription = Boolean(draft?.items.some((item) => item.category_name.toLowerCase().includes("lens") || Boolean(item.lens_name.trim())));

  const totals = useMemo(() => {
    if (!draft || !selectedShop || draft.items.length === 0) return null;
    const lines: SaleLineInput[] = draft.items.map((item) => ({
      id: item.id,
      category_id: item.category_id,
      product_id: null,
      category_name: item.category_name,
      name: item.name,
      details_json: item.lens_name.trim() ? JSON.stringify({ lens_name: item.lens_name.trim() }) : null,
      qty: item.qty,
      unit_price_paise: item.unit_price_paise,
      hsn: selectedShop.gst_applied ? item.hsn.trim() || null : null,
      gst_rate_bp: selectedShop.gst_applied ? item.gst_rate_bp : 0
    }));
    const isIgst = Boolean(selectedShop.state_code && draft.customer?.state_code && selectedShop.state_code !== draft.customer.state_code);
    try {
      return calculateSaleTotals({ lines, discount: draft.discount, gst_applied: selectedShop.gst_applied, tax_inclusive: selectedShop.tax_inclusive, tax_split: isIgst ? "igst" : "cgst_sgst" });
    } catch {
      return null;
    }
  }, [draft, selectedShop]);

  function updateDraft(updater: (current: SaleDraft) => SaleDraft) {
    setDraft((current) => current ? updater(current) : current);
  }

  function removeItem(id: string) {
    updateDraft((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }));
  }

  function updateItem(id: string, next: SaleItemDraft) {
    updateDraft((current) => ({ ...current, items: current.items.map((item) => item.id === id ? next : item) }));
  }

  async function useLastPrescription() {
    if (!draft?.customer) return;
    setPrescriptionBusy(true);
    setError(null);
    try {
      const response = await apiRequest<{ prescriptions: Array<PrescriptionInput & { id: string }> }>(`/api/customers/${draft.customer.id}/prescriptions`);
      const latest = response.prescriptions[0];
      if (!latest) { setError("This customer has no saved prescription yet."); return; }
      updateDraft((current) => ({ ...current, prescription: latest, prescription_id: latest.id }));
      setStep("payment");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPrescriptionBusy(false);
    }
  }

  async function savePrescription(value: PrescriptionInput) {
    if (!draft?.customer) return;
    if (!hasPrescriptionGridValues(value)) {
      updateDraft((current) => ({ ...current, prescription: null, prescription_id: null }));
      setStep("payment");
      return;
    }
    setPrescriptionBusy(true);
    setError(null);
    try {
      const savedPrescription = await jsonRequest<PrescriptionInput & { id: string }>(`/api/customers/${draft.customer.id}/prescriptions`, "POST", value);
      updateDraft((current) => ({ ...current, prescription: value, prescription_id: savedPrescription.id }));
      setStep("payment");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPrescriptionBusy(false);
    }
  }

  async function saveSale(firstPayment: PaymentPayload | null = null): Promise<PaymentSubmissionResult> {
    if (!draft || !draft.customer || !selectedShop || !totals || !user) return "rejected";
    setLastPayment(firstPayment);
    setSaving(true);
    setError(null);
    try {
      const response = await jsonRequest<SaleResponse>("/api/sales", "POST", {
        id: draft.id,
        shop_id: selectedShop.id,
        customer_id: draft.customer.id,
        prescription_id: draft.prescription_id,
        items: draft.items.map((item) => ({
          category_id: item.category_id,
          category_name: item.category_name,
          name: item.name,
          lens_name: item.lens_name.trim() || null,
          qty: item.qty,
          unit_price_paise: item.unit_price_paise,
          gst_rate_bp: item.gst_rate_bp,
          hsn: item.hsn.trim() || null
        })),
        discount: draft.discount,
        notes: draft.notes || null,
        first_payment: firstPayment
      });
      cacheSale(user.id, response);
      window.localStorage.removeItem(saleDraftCacheKey(user.id, draft.shop_id));
      navigate(`/invoice/${response.id}`, { replace: true });
      return "saved";
    } catch (caught) {
      setError(errorText(caught));
      const networkFailure = isNetworkError(caught);
      if (networkFailure) setError("No connection — your sale is safe on this device");
      return networkFailure ? "retry" : "rejected";
    } finally {
      setSaving(false);
    }
  }

  if (loading || !draft || !selectedShop || !user) {
    return <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-sm text-muted">{shops.length === 0 && !loading ? "No shop is assigned to this account." : "Preparing sale"}</main>;
  }
  const visibleIndex = stepLabels.findIndex((item) => item.id === step);
  const readyDraft = draft;
  const continueReason = step === "customer" && !readyDraft.customer ? "Choose a customer to continue" : step === "items" && readyDraft.items.length === 0 ? "Add an item to continue" : null;

  function next() {
    if (step === "customer" && !readyDraft.customer) { setError("Choose a customer to continue."); return; }
    if (step === "items" && readyDraft.items.length === 0) { setError("Add at least one item to continue."); return; }
    if (step === "prescription") {
      if (!hasPrescriptionGridValues(readyDraft.prescription)) {
        updateDraft((current) => ({ ...current, prescription: null, prescription_id: null }));
        setError(null);
        setStep("payment");
        return;
      }
      const validationErrors = validatePrescription(readyDraft.prescription ?? emptyPrescription());
      if (Object.keys(validationErrors).length > 0) {
        setError("Complete the prescription fields before continuing.");
        return;
      }
      if (!readyDraft.prescription_id) { setError("Save the prescription or choose Skip to continue without one."); return; }
    }
    if (step === "payment" && !totals) { setError("Add a valid item before saving."); return; }
    setError(null);
    if (step === "customer") setStep("items");
    else if (step === "items") setStep(requiresPrescription ? "prescription" : "payment");
    else if (step === "prescription") setStep("payment");
  }

  return (
    <Page width="list" noBottomPadding className="min-h-screen bg-bg pb-28 text-fg">
      <header className="sticky top-0 z-20 border-b border-rule bg-bg"><div className="mx-auto flex min-h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-8"><div><p className="font-display font-bold">New sale</p><p className="text-sm text-muted">{selectedShop.name}</p>{!online ? <p className="offline-status mt-1" aria-live="polite">Offline</p> : null}</div><Button variant="secondary" type="button" onClick={() => navigate("/")}>Exit</Button></div></header>
      <div className="mx-auto max-w-4xl px-5 py-6 sm:px-8">
         <div className="mt-2" aria-label={`Step ${visibleIndex + 1} of 4`}><div className="flex items-center justify-between text-sm text-muted"><span>Step {visibleIndex + 1} of 4</span><span>{stepLabels[visibleIndex]?.label}</span></div><div className="mt-3 h-px bg-rule"><div className="h-px bg-fg transition-[width]" style={{ width: `${((visibleIndex + 1) / 4) * 100}%` }} /></div></div>
         {step === "customer" ? <section className="mt-8 border border-rule bg-surface p-6"><h1 className="font-display text-2xl font-bold tracking-tight">Who is this sale for?</h1><div className="mt-6"><CustomerPicker value={draft.customer} onChange={(customer) => updateDraft((current) => ({ ...current, customer, prescription_id: null, prescription: null }))} /></div></section> : null}
         {step === "items" ? <ItemsStep categories={categories} shop={selectedShop} userId={user.id} items={draft.items} onAdd={(item) => updateDraft((current) => ({ ...current, items: [...current.items, item] }))} onUpdate={updateItem} onRemove={removeItem} onOpenPrescription={() => { setError(null); setStep("prescription"); }} /> : null}
          {step === "prescription" ? <section className="mt-8 border border-rule bg-surface p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="font-display text-2xl font-bold tracking-tight">Prescription</h1><p className="mt-2 text-sm text-muted">Optional. Add one, or skip this step.</p></div><div className="flex flex-wrap gap-2"><Button variant="secondary" type="button" disabled={prescriptionBusy || !draft.customer} onClick={() => void useLastPrescription()} loading={prescriptionBusy}>Use last prescription</Button><Button variant="ghost" type="button" disabled={prescriptionBusy} onClick={() => { updateDraft((current) => ({ ...current, prescription: null, prescription_id: null })); setError(null); setStep("payment"); }}>Skip</Button></div></div><div className="mt-6"><RxForm key={draft.prescription_id ?? "new"} initialValue={draft.prescription ?? emptyPrescription()} busy={prescriptionBusy} serverError={error} onChange={(value) => updateDraft((current) => ({ ...current, prescription: value, prescription_id: null }))} onSubmit={savePrescription} /></div></section> : null}
          {step === "payment" && totals ? <section className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]"><div className="rounded-none border border-rule bg-surface p-6"><p className="text-sm text-muted">Step {visibleIndex + 1} of 4</p><h1 className="mt-2 font-display text-2xl font-bold tracking-tight">Payment</h1><PaymentStepSummary draft={draft} shop={selectedShop} totals={totals} setDiscount={(discount) => updateDraft((current) => ({ ...current, discount }))} setNotes={(notes) => updateDraft((current) => ({ ...current, notes }))} /><PaymentPanel shop={selectedShop} totalPaise={totals.total_paise} invoiceNote={`Sale ${draft.id.slice(0, 8)}`} pendingKey={paymentCacheKey("sale", user.id, selectedShop.id, draft.id)} isAdmin={user.role === "admin"} busy={saving} error={error} onConfirm={(payment) => saveSale(payment)} onSkip={() => void saveSale(null)} confirmLabel="Payment received" sticky /></div><aside className="hidden border-l border-rule pl-6 lg:block"><p className="text-sm text-muted">Live total</p><p className="mt-2 font-display text-3xl font-bold tabular-nums">{formatINR(totals.total_paise)}</p><p className="mt-6 text-sm text-muted">Balance after payment updates as you type.</p></aside></section> : null}
      </div>
       {error && step !== "prescription" ? <div className="fixed bottom-24 left-1/2 z-30 flex w-[calc(100%-2.5rem)] max-w-4xl -translate-x-1/2 items-center justify-between gap-4 rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert"><span>{error}</span>{error === "No connection — your sale is safe on this device" && step !== "payment" ? <Button className="shrink-0" variant="danger" type="button" disabled={saving} onClick={() => void saveSale(lastPayment)}>Retry</Button> : null}</div> : null}
        {step !== "payment" ? <BottomBar label="Total" value={totals ? formatINR(totals.total_paise) : "—"} action={<div className="flex flex-col items-end gap-1">{continueReason ? <span className="text-right text-[11px] text-muted">{continueReason}</span> : null}<div className="flex gap-2"><Button variant="secondary" type="button" disabled={visibleIndex === 0 || saving} onClick={() => setStep(stepLabels[Math.max(0, visibleIndex - 1)].id)}>Back</Button><Button variant="primary" type="button" disabled={saving || Boolean(continueReason)} onClick={next} loading={saving}>Continue</Button></div></div>} /> : null}
    </Page>
  );
}

function blankEditor(categories: Category[], shop: PublicShop, userId: string): ItemEditorState {
  return { categoryId: categories[0]?.id ?? "", name: "", lensName: "", priceText: "", qtyText: "1", gstText: shop.gst_applied ? readLastGstRate(userId, shop.id) : "0", hsn: "", moreOpen: false };
}

function editorFromItem(item: SaleItemDraft): ItemEditorState {
  return { categoryId: item.category_id ?? "", name: item.name, lensName: item.lens_name, priceText: paiseToRupees(item.unit_price_paise), qtyText: String(item.qty), gstText: String(item.gst_rate_bp / 100), hsn: item.hsn, moreOpen: Boolean(item.hsn) };
}

function ItemsStep({ categories, shop, userId, items, onAdd, onUpdate, onRemove, onOpenPrescription }: { categories: Category[]; shop: PublicShop; userId: string; items: SaleItemDraft[]; onAdd: (item: SaleItemDraft) => void; onUpdate: (id: string, item: SaleItemDraft) => void; onRemove: (id: string) => void; onOpenPrescription: () => void }) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editor, setEditor] = useState<ItemEditorState>(() => blankEditor(categories, shop, userId));
  const [editorError, setEditorError] = useState<string | null>(null);

  function openEditor(item?: SaleItemDraft) {
    setEditingId(item?.id ?? null);
    setEditor(item ? editorFromItem(item) : blankEditor(categories, shop, userId));
    setEditorError(null);
    setEditorOpen(true);
  }

  function saveEditor() {
    const category = categories.find((candidate) => candidate.id === editor.categoryId);
    const name = editor.name.trim();
    const qty = Number(editor.qtyText);
    let price = 0;
    if (!category || !name) { setEditorError("Choose a category and enter an item name."); return; }
    try { price = rupeesToPaise(editor.priceText); } catch { setEditorError("Enter a valid price with at most two decimals."); return; }
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QUANTITY) { setEditorError(`Quantity must be between 1 and ${MAX_QUANTITY}.`); return; }
    if (price > MAX_UNIT_PRICE_PAISE || BigInt(price) * BigInt(qty) >= BigInt(Number.MAX_SAFE_INTEGER)) { setEditorError("The line amount is too large."); return; }
    const gst = shop.gst_applied ? percentToBasisPoints(editor.gstText, 50) : 0;
    if (gst === null) { setEditorError("GST must be between 0% and 50%."); return; }
    const next: SaleItemDraft = { id: editingId ?? crypto.randomUUID(), category_id: category.id, category_name: category.name, name, lens_name: editor.lensName.trim(), qty, unit_price_paise: price, gst_rate_bp: gst, hsn: editor.hsn.trim() };
    if (editingId) onUpdate(editingId, next); else onAdd(next);
    if (shop.gst_applied) { try { window.localStorage.setItem(gstRateCacheKey(userId, shop.id), editor.gstText || "0"); } catch { /* Best effort. */ } }
    setEditorOpen(false);
  }

  return <section className="mt-8 rounded-token border border-rule bg-surface p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold tracking-tight">Add items</h1><p className="mt-2 text-sm text-muted">Use a free-text item name and enter the price for this sale.</p></div><Button variant="primary" type="button" onClick={() => openEditor()}>Add item</Button></div><div className="mt-6 flex flex-wrap gap-2" aria-label="Categories">{categories.map((category) => <Button key={category.id} size="sm" variant={editor.categoryId === category.id && editorOpen ? "primary" : "secondary"} type="button" onClick={() => { setEditor((current) => ({ ...current, categoryId: category.id })); setEditorOpen(true); }}>{category.name}</Button>)}</div><div className="mt-6 space-y-4">{items.length === 0 ? <EmptyState title="No items yet" description="Add an item to build this sale." /> : items.map((item) => <article className="rounded-token border border-border bg-bg/40 p-4" key={item.id}><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="font-medium">{item.name}</p><p className="mt-1 text-sm text-muted">{item.category_name}{item.lens_name ? ` · ${item.lens_name}` : ""} · {formatINR(item.unit_price_paise)} each</p></div><div className="flex gap-3"><Button className="px-0 text-sm" variant="ghost" type="button" onClick={() => openEditor(item)}>Edit</Button><Button className="px-0 text-sm" variant="ghost" type="button" onClick={() => onRemove(item.id)}>Remove</Button></div></div><div className="mt-4 flex items-center justify-between gap-3 text-sm"><span>Qty {item.qty}</span><span className="font-semibold">{formatINR(item.unit_price_paise * item.qty)}</span></div></article>)}</div><Button className="mt-6" variant="ghost" type="button" onClick={onOpenPrescription}>Add prescription anyway</Button><BottomSheet open={editorOpen} title={editingId ? "Edit item" : "Add item"} sideOnDesktop onClose={() => setEditorOpen(false)}><div className="space-y-4"><div className="flex flex-wrap gap-2">{categories.map((category) => <Button key={category.id} size="sm" variant={editor.categoryId === category.id ? "primary" : "secondary"} type="button" onClick={() => setEditor((current) => ({ ...current, categoryId: category.id }))}>{category.name}</Button>)}</div><Input label="Item name*" autoFocus required value={editor.name} onChange={(event) => setEditor((current) => ({ ...current, name: event.target.value }))} /><Input label="Lens name (optional)" value={editor.lensName} onChange={(event) => setEditor((current) => ({ ...current, lensName: event.target.value }))} /><div className="grid gap-4 sm:grid-cols-2"><Input label="Price*" inputMode="decimal" type="text" required prefix="₹" value={editor.priceText} onChange={(event) => setEditor((current) => ({ ...current, priceText: event.target.value }))} /><Input label="Qty" inputMode="numeric" type="number" min="1" max="10000" value={editor.qtyText} onChange={(event) => setEditor((current) => ({ ...current, qtyText: event.target.value }))} /></div>{shop.gst_applied ? <Input label="GST %" inputMode="decimal" type="text" value={editor.gstText} onChange={(event) => setEditor((current) => ({ ...current, gstText: event.target.value }))} /> : null}<Button className="w-full justify-start" variant="ghost" type="button" onClick={() => setEditor((current) => ({ ...current, moreOpen: !current.moreOpen }))}>{editor.moreOpen ? "Hide more" : "More"}</Button>{editor.moreOpen ? <Input label="HSN (optional)" value={editor.hsn} onChange={(event) => setEditor((current) => ({ ...current, hsn: event.target.value }))} /> : null}{editorError ? <p className="text-sm text-danger" role="alert">{editorError}</p> : null}<Button className="w-full" variant="primary" type="button" onClick={saveEditor}>{editingId ? "Save item" : "Add item"}</Button></div></BottomSheet></section>;
}

function PaymentStepSummary({ draft, shop, totals, setDiscount, setNotes }: { draft: SaleDraft; shop: PublicShop; totals: ReturnType<typeof calculateSaleTotals>; setDiscount: (discount: SaleDiscount) => void; setNotes: (notes: string) => void }) {
  const [discountText, setDiscountText] = useState(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100));
  const [noteOpen, setNoteOpen] = useState(Boolean(draft.notes));
  useEffect(() => { setDiscountText(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100)); }, [draft.discount]);
  function updateDiscountType(type: SaleDiscount["type"]) { setDiscountText("0"); setDiscount(type === "amount" ? { type: "amount", amount_paise: 0 } : { type: "percent", percent_bp: 0 }); }
  function updateDiscountValue(value: string) { setDiscountText(value); if (draft.discount.type === "amount") { try { setDiscount({ type: "amount", amount_paise: rupeesToPaise(value) }); } catch { /* Keep the input editable. */ } } else { const percent = percentToBasisPoints(value); if (percent !== null) setDiscount({ type: "percent", percent_bp: percent }); } }
  return <div className="mt-6 space-y-5"><div className="divide-y divide-rule border-y border-rule">{totals.lines.map((line) => <div className="flex justify-between gap-4 py-3 text-sm" key={`${line.id ?? "item"}-${line.name}`}><span>{line.name} × {line.qty}</span><span className="font-medium">{formatINR(line.line_total_paise)}</span></div>)}</div><div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium text-fg"><span className="text-[13px] font-medium text-muted">Discount type</span><select className="mt-2 h-11 w-full rounded-none border border-rule bg-surface px-3 text-sm text-fg" value={draft.discount.type} onChange={(event) => updateDiscountType(event.target.value as SaleDiscount["type"])}><option value="amount">Amount</option><option value="percent">Percent</option></select></label><Input label={`Discount ${draft.discount.type === "amount" ? "(₹)" : "(%)"}`} controlSize="sm" type="text" inputMode="decimal" min="0" value={discountText} onChange={(event) => updateDiscountValue(event.target.value)} /></div><div className="border-y border-rule"><Button className="w-full justify-between px-0" variant="ghost" type="button" onClick={() => setNoteOpen((value) => !value)}>Add note <span aria-hidden="true">{noteOpen ? "−" : "+"}</span></Button>{noteOpen ? <Textarea wrapperClassName="pb-4" label="Note" controlSize="sm" maxLength={2000} value={draft.notes} onChange={(event) => setNotes(event.target.value)} /> : null}</div><div className="flex justify-between gap-4 text-sm"><span className="text-muted">Total</span><span className="font-semibold">{formatINR(totals.total_paise)}</span></div></div>;
}

function ReviewStep({ draft, shop, totals, setDiscount, setNotes }: { draft: SaleDraft; shop: PublicShop; totals: ReturnType<typeof calculateSaleTotals> | null; setDiscount: (discount: SaleDiscount) => void; setNotes: (notes: string) => void }) {
  const [discountText, setDiscountText] = useState(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100));
  useEffect(() => { setDiscountText(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100)); }, [draft.discount]);
  function updateDiscountType(type: SaleDiscount["type"]) { setDiscountText("0"); setDiscount(type === "amount" ? { type: "amount", amount_paise: 0 } : { type: "percent", percent_bp: 0 }); }
  function updateDiscountValue(value: string) { setDiscountText(value); if (draft.discount.type === "amount") { try { setDiscount({ type: "amount", amount_paise: rupeesToPaise(value) }); } catch { /* Keep the input editable. */ } } else { const percent = percentToBasisPoints(value); if (percent !== null) setDiscount({ type: "percent", percent_bp: percent }); } }
  return <section className="mt-8 rounded-token border border-border bg-surface p-6"><h1 className="text-2xl font-semibold tracking-tight">Review sale</h1><p className="mt-2 text-sm text-muted">Check the total before saving this invoice as unpaid.</p><div className="mt-6 rounded-token border border-border bg-bg/50 p-4"><p className="font-medium">{draft.customer?.name}</p><p className="mt-1 text-sm text-muted">{draft.customer?.phone} · {shop.name}</p></div>{totals ? <><div className="mt-5 divide-y divide-border">{totals.lines.map((line) => <div className="flex justify-between gap-4 py-3 text-sm" key={`${line.id ?? "item"}-${line.name}`}><span>{line.name} × {line.qty}{line.discount_paise > 0 ? <span className="ml-2 text-xs text-muted">− {formatINR(line.discount_paise)}</span> : null}</span><span className="font-medium">{formatINR(line.line_total_paise)}</span></div>)}</div><div className="mt-6 grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium text-fg"><span className="text-[13px] font-medium text-muted">Discount type</span><select className="mt-2 h-11 w-full rounded-token border border-rule bg-surface px-3 text-sm text-fg" value={draft.discount.type} onChange={(event) => updateDiscountType(event.target.value as SaleDiscount["type"])}><option value="amount">Amount</option><option value="percent">Percent</option></select></label><Input label={`Discount ${draft.discount.type === "amount" ? "(₹)" : "(%)"}`} controlSize="sm" type="text" inputMode="decimal" min="0" value={discountText} onChange={(event) => updateDiscountValue(event.target.value)} /></div><Textarea wrapperClassName="mt-4" label="Notes" controlSize="sm" maxLength={2000} value={draft.notes} onChange={(event) => setNotes(event.target.value)} /><div className="mt-6 space-y-2 border-t border-border pt-5 text-sm"><div className="flex justify-between gap-4"><span className="text-muted">Subtotal</span><span>{formatINR(totals.subtotal_paise)}</span></div><div className="flex justify-between gap-4"><span className="text-muted">Discount</span><span>− {formatINR(totals.discount_paise)}</span></div>{shop.gst_applied ? <><div className="flex justify-between gap-4"><span className="text-muted">Taxable</span><span>{formatINR(totals.taxable_paise)}</span></div><div className="flex justify-between gap-4"><span className="text-muted">GST</span><span>{formatINR(totals.cgst_paise + totals.sgst_paise + totals.igst_paise)}</span></div></> : null}<div className="flex justify-between gap-4 border-t border-border pt-3 text-base font-bold"><span>Total</span><span>{formatINR(totals.total_paise)}</span></div></div></> : <p className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger">Add a valid item to calculate the sale total.</p>}</section>;
}
