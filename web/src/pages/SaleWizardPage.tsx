import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { z } from "zod";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, X } from "lucide-react";
import {
  categoryListResponseSchema,
  categorySchema,
  customerSchema,
  deliveryDateSchema,
  billerListResponseSchema,
  lensNameListResponseSchema,
  saleDiscountSchema,
  prescriptionRecordSchema,
  saleCreateSchema,
  discountFormSchema,
  rupeeTextSchema,
  gstPercentTextSchema,
  type Category,
  type Customer,
  type Biller,
  type LensName,
  type PublicShop
} from "../../../shared/schemas";
import { calculateSaleTotals, type SaleDiscount, type SaleLineInput } from "../../../shared/totals";
import { formatINR, MAX_QUANTITY, MAX_UNIT_PRICE_PAISE, paiseToRupees } from "../../../shared/money";
import { emptyPrescription, RxForm } from "../components/RxForm";
import { CustomerPicker } from "../components/CustomerPicker";
import { PaymentPanel, type PaymentDraft, type PaymentPayload, type PaymentSubmissionResult } from "../components/PaymentPanel";
import { CreatableCombobox, type CatalogOption } from "../components/CatalogCombobox";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { cacheSale, gstRateCacheKey, paymentCacheKey, saleDraftCacheKey, type SaleResponse } from "../lib/sales";
import type { PrescriptionInput } from "../../../shared/rx";
import { BottomBar, BottomSheet, Button, EmptyState, Input, Page, Select, Textarea, useToast } from "../components/ui";
import { focusFirstError, useSchemaForm } from "../hooks/useSchemaForm";
import { itemEditorFormSchema } from "../lib/form-schemas";
import { cacheBillers, readCachedBillers } from "../lib/billers";

export type WizardStep = "customer" | "items" | "prescription" | "payment";

interface SaleItemDraft {
  id: string;
  category_id: string | null;
  category_name: string;
  lens_name: string;
  qty: number;
  unit_price_paise: number;
  gst_rate_bp: number;
}

export interface SaleDraft {
  id: string;
  shop_id: string;
  customer: Customer | null;
  items: SaleItemDraft[];
  prescription_id: string | null;
  prescription: PrescriptionInput | null;
  discount: SaleDiscount;
  delivery_date: string | null;
  notes: string;
  payment: PaymentDraft | null;
  billed_by_user_id: string | null;
}

interface RestoredDraft {
  draft: SaleDraft;
  step: WizardStep;
}

interface ItemEditorState {
  categoryId: string;
  lensName: string;
  lensVisible: boolean;
  priceText: string;
  qtyText: string;
  gstText: string;
}

const stepLabels: Array<{ id: WizardStep; label: string }> = [
  { id: "customer", label: "Customer" },
  { id: "items", label: "Items" },
  { id: "prescription", label: "Prescription" },
  { id: "payment", label: "Payment" }
];

const WIZARD_HISTORY_KEY = "optical-pos-sale-wizard";

interface WizardHistoryEntry {
  draftId: string;
  step: WizardStep;
}

function wizardHistoryEntry(state: unknown): WizardHistoryEntry | null {
  if (typeof state !== "object" || state === null) return null;
  const value = (state as Record<string, unknown>)[WIZARD_HISTORY_KEY];
  if (typeof value !== "object" || value === null) return null;
  const entry = value as Partial<WizardHistoryEntry>;
  const validSteps: WizardStep[] = ["customer", "items", "prescription", "payment"];
  return typeof entry.draftId === "string" && validSteps.includes(entry.step as WizardStep)
    ? { draftId: entry.draftId, step: entry.step as WizardStep }
    : null;
}

function withWizardHistory(state: unknown, draftId: string, step: WizardStep): Record<string, unknown> {
  return { ...(typeof state === "object" && state !== null ? state : {}), [WIZARD_HISTORY_KEY]: { draftId, step } };
}

function newDraft(shopId: string): SaleDraft {
  return { id: crypto.randomUUID(), shop_id: shopId, customer: null, items: [], prescription_id: null, prescription: null, discount: { type: "amount", amount_paise: 0 }, delivery_date: null, notes: "", payment: null, billed_by_user_id: null };
}

function restorePaymentDraft(value: unknown): PaymentDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Partial<PaymentDraft>;
  if ((candidate.mode !== "full" && candidate.mode !== "advance") || (candidate.method !== "cash" && candidate.method !== "upi")
    || typeof candidate.amountText !== "string" || typeof candidate.upiRef !== "string") return null;
  return { mode: candidate.mode, method: candidate.method, amountText: candidate.amountText, upiRef: candidate.upiRef };
}

export function restoreSaleDraft(value: unknown): SaleDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Partial<SaleDraft>;
  if (typeof candidate.id !== "string" || typeof candidate.shop_id !== "string" || !Array.isArray(candidate.items)) return null;
  const customer = candidate.customer === null ? null : customerSchema.safeParse(candidate.customer);
  if (customer && !customer.success) return null;
  const discount = saleDiscountSchema.safeParse(candidate.discount);
  const deliveryDate = deliveryDateSchema.nullable().safeParse(candidate.delivery_date ?? null);
  if (!discount.success || !deliveryDate.success || typeof candidate.notes !== "string") return null;
  const prescription = candidate.prescription === null || candidate.prescription === undefined ? null : prescriptionRecordSchema.safeParse(candidate.prescription);
  if (prescription && !prescription.success) return null;
  const payment = candidate.payment === null || candidate.payment === undefined ? null : restorePaymentDraft(candidate.payment);
  if (candidate.payment !== null && candidate.payment !== undefined && !payment) return null;
  const items: SaleItemDraft[] = [];
  for (const item of candidate.items) {
    if (typeof item !== "object" || item === null) return null;
    const row = item as Partial<SaleItemDraft> & { name?: unknown };
    const categoryName = typeof row.category_name === "string" && row.category_name.trim()
      ? row.category_name.trim()
      : typeof row.name === "string" && row.name.trim() ? row.name.trim() : "";
    const qty = row.qty === undefined ? 1 : row.qty;
    const unitPrice = row.unit_price_paise;
    const gstRate = row.gst_rate_bp;
    if (typeof row.id !== "string" || !categoryName || typeof qty !== "number" || !Number.isSafeInteger(qty) || qty < 1 || qty > MAX_QUANTITY
      || typeof unitPrice !== "number" || !Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > MAX_UNIT_PRICE_PAISE
      || typeof gstRate !== "number" || !Number.isSafeInteger(gstRate) || gstRate < 0 || gstRate > 5000) return null;
    items.push({
      id: row.id,
      category_id: typeof row.category_id === "string" ? row.category_id : null,
      category_name: categoryName,
      lens_name: typeof row.lens_name === "string" ? row.lens_name.trim() : "",
      qty,
      unit_price_paise: unitPrice,
      gst_rate_bp: gstRate
    });
  }
  return {
    id: candidate.id,
    shop_id: candidate.shop_id,
    customer: customer && customer.success ? customer.data : null,
    items,
    prescription_id: typeof candidate.prescription_id === "string" ? candidate.prescription_id : null,
    prescription: prescription && prescription.success ? {
      ...prescription.data,
      r_sph: prescription.data.r_sph ?? Number.NaN, r_cyl: prescription.data.r_cyl ?? Number.NaN, r_add: prescription.data.r_add ?? Number.NaN,
      l_sph: prescription.data.l_sph ?? Number.NaN, l_cyl: prescription.data.l_cyl ?? Number.NaN, l_add: prescription.data.l_add ?? Number.NaN
    } : null,
    discount: discount.data,
    delivery_date: deliveryDate.data,
    notes: candidate.notes,
    payment,
    billed_by_user_id: typeof candidate.billed_by_user_id === "string" ? candidate.billed_by_user_id : null
  };
}

function readDraft(userId: string, shops: PublicShop[], activeShopId: string): RestoredDraft | null {
  try {
    const raw = window.localStorage.getItem(saleDraftCacheKey(userId, activeShopId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const stored = typeof parsed === "object" && parsed !== null && "draft" in parsed ? parsed as { draft?: unknown; step?: WizardStep } : { draft: parsed, step: "customer" as WizardStep };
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
  return "No connection. Try again.";
}

function hasPrescriptionGridValues(value: PrescriptionInput | null): boolean {
  if (!value) return false;
  return [value.r_sph, value.r_cyl, value.r_axis, value.r_add, value.l_sph, value.l_cyl, value.l_axis, value.l_add].some((field) => field !== null && field !== undefined && field !== 0);
}

function isNetworkError(error: unknown): boolean { return !(error instanceof ApiError); }

function readLastGstRate(userId: string, shopId: string): string {
  try {
    const value = window.localStorage.getItem(gstRateCacheKey(userId, shopId)) ?? "0";
    return gstPercentTextSchema.safeParse(value).success ? value : "0";
  } catch { return "0"; }
}

function isLensCategory(category: Category | null | undefined): boolean {
  return Boolean(category && (category.kind === "lens" || category.kind === "contact_lens" || category.name.toLocaleLowerCase().includes("lens")));
}

function billerLabel(biller: Biller, showRole: boolean): string {
  return showRole ? `${biller.name} · ${biller.role === "admin" ? "Admin" : "Shopkeeper"}` : biller.name;
}

function lensNameFromDetails(details: string | null | undefined): string {
  if (!details) return "";
  try {
    const parsed: unknown = JSON.parse(details);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return "";
    const value = (parsed as { lens_name?: unknown }).lens_name;
    return typeof value === "string" ? value : "";
  } catch { return ""; }
}

export function wizardStepAfterContinue(current: WizardStep, requiresPrescription: boolean): WizardStep {
  if (current === "customer") return "items";
  if (current === "items") return requiresPrescription ? "prescription" : "payment";
  if (current === "prescription") return "payment";
  return current;
}

export function wizardPreviousStep(current: WizardStep, requiresPrescription = true): WizardStep | null {
  if (current === "payment") return requiresPrescription ? "prescription" : "items";
  if (current === "prescription") return "items";
  if (current === "items") return "customer";
  return null;
}

export function hasSaleDraftData(value: SaleDraft): boolean {
  const discount = value.discount;
  const hasDiscount = discount.type === "amount" ? discount.amount_paise > 0 : discount.percent_bp > 0;
  return Boolean(value.customer || value.items.length > 0 || value.prescription_id || hasPrescriptionGridValues(value.prescription)
    || hasDiscount
    || value.delivery_date || value.notes.trim() || value.payment);
}

export function canStartSaleSave(saving: boolean): boolean {
  return !saving;
}

export function SaleWizardPage() {
  const navigate = useNavigate();
  const { shops, user, activeShopId } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [lensNames, setLensNames] = useState<LensName[]>([]);
  const [billers, setBillers] = useState<Biller[]>([]);
  const [billerNotice, setBillerNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<SaleDraft | null>(null);
  const [step, setStep] = useState<WizardStep>("customer");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prescriptionBusy, setPrescriptionBusy] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [lastPayment, setLastPayment] = useState<PaymentPayload | null>(null);
  const [exitSheetOpen, setExitSheetOpen] = useState(false);
  const toast = useToast();
  const summaryValidationRef = useRef<(() => SaleSummaryInput | null) | null>(null);
  const historyReadyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([apiRequest<unknown>("/api/categories"), apiRequest<unknown>("/api/lens-names")])
      .then(([categoryPayload, lensPayload]) => {
        if (cancelled) return;
        setCategories(categoryListResponseSchema.parse(categoryPayload).categories);
        setLensNames(lensNameListResponseSchema.parse(lensPayload).lens_names);
      })
      .catch((caught: unknown) => { if (!cancelled) { setError(null); toast.showError(caught); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!user || !activeShopId) return;
    let cancelled = false;
    const currentUser: Biller = { id: user.id, name: user.name, role: user.role };
    const cached = readCachedBillers(user.id, activeShopId);
    setBillers([]);
    setBillerNotice(null);
    void apiRequest<unknown>(`/api/users/billers?shop_id=${encodeURIComponent(activeShopId)}`)
      .then((payload) => {
        if (cancelled) return;
        const next = billerListResponseSchema.parse(payload).billers;
        if (!next.length) throw new Error("No active billed-by users are available for this shop");
        setBillers(next);
        cacheBillers(user.id, activeShopId, next);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        if (!(caught instanceof ApiError)) {
          setBillers(cached?.length ? cached : [currentUser]);
          setBillerNotice("Using identities saved on this device. Availability is checked when the sale syncs.");
        } else {
          setBillers([]);
          setBillerNotice("Unable to load billed-by users. Reconnect or reload before saving.");
        }
      });
    return () => { cancelled = true; };
  }, [activeShopId, user, online]);

  useEffect(() => {
    if (shops.length === 0 || draft || !activeShopId || !user) return;
    const restored = readDraft(user.id, shops, activeShopId);
    setDraft(restored?.draft ?? newDraft(activeShopId));
    if (restored) setStep(restored.step);
  }, [shops, activeShopId, draft, user]);

  useEffect(() => {
    if (billers.length !== 1) return;
    setDraft((current) => current && !current.billed_by_user_id ? { ...current, billed_by_user_id: billers[0].id } : current);
  }, [billers, draft?.id]);

  useEffect(() => {
    if (!draft || !user) return;
    try { window.localStorage.setItem(saleDraftCacheKey(user.id, draft.shop_id), JSON.stringify({ draft, step })); } catch { /* Best effort draft persistence. */ }
  }, [draft, step, user]);

  useEffect(() => {
    if (!draft || historyReadyRef.current) return;
    window.history.replaceState(withWizardHistory(window.history.state, draft.id, step), "", window.location.href);
    historyReadyRef.current = true;
  }, [draft, step]);

  useEffect(() => {
    function onPopState(event: PopStateEvent) {
      if (!draft) return;
      const entry = wizardHistoryEntry(event.state);
      if (!entry || entry.draftId !== draft.id) return;
      setError(null);
      setStep(entry.step);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [draft]);

  useEffect(() => {
    const markOnline = () => setOnline(true);
    const markOffline = () => setOnline(false);
    window.addEventListener("online", markOnline);
    window.addEventListener("offline", markOffline);
    return () => { window.removeEventListener("online", markOnline); window.removeEventListener("offline", markOffline); };
  }, []);

  const selectedShop = shops.find((shop) => shop.id === activeShopId) ?? null;
  const requiresPrescription = Boolean(draft?.items.some((item) => {
    const category = categories.find((candidate) => candidate.id === item.category_id);
    return Boolean(category?.requires_rx || isLensCategory(category) || item.lens_name.trim());
  }));
  const totals = useMemo(() => {
    if (!draft || !selectedShop || draft.items.length === 0) return null;
    const lines: SaleLineInput[] = draft.items.map((item) => ({
      id: item.id,
      category_id: item.category_id,
      product_id: null,
      category_name: item.category_name,
      details_json: item.lens_name.trim() ? JSON.stringify({ lens_name: item.lens_name.trim() }) : null,
      qty: item.qty,
      unit_price_paise: item.unit_price_paise,
      gst_rate_bp: selectedShop.gst_applied ? item.gst_rate_bp : 0
    }));
    const isIgst = Boolean(selectedShop.state_code && draft.customer?.state_code && selectedShop.state_code !== draft.customer.state_code);
    try {
      return calculateSaleTotals({ lines, discount: draft.discount, gst_applied: selectedShop.gst_applied, tax_inclusive: selectedShop.tax_inclusive, tax_split: isIgst ? "igst" : "cgst_sgst" });
    } catch { return null; }
  }, [draft, selectedShop]);
  const selectedBillerId = draft?.billed_by_user_id ?? "";
  const selectedBillerAvailable = billers.some((biller) => biller.id === selectedBillerId);

  function updateDraft(updater: (current: SaleDraft) => SaleDraft) { setDraft((current) => current ? updater(current) : current); }
  function removeItem(id: string) { updateDraft((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) })); }
  function updateItem(id: string, next: SaleItemDraft) { updateDraft((current) => ({ ...current, items: current.items.map((item) => item.id === id ? next : item) })); }

  function goToStep(next: WizardStep) {
    if (!draft || next === step) return;
    window.history.pushState(withWizardHistory(window.history.state, draft.id, next), "", window.location.href);
    setError(null);
    setStep(next);
  }

  function goBack() {
    if (saving) return;
    if (draft && wizardHistoryEntry(window.history.state)?.draftId === draft.id) {
      window.history.back();
      return;
    }
    const previous = wizardPreviousStep(step, requiresPrescription);
    if (previous) setStep(previous);
  }

  function persistDraft() {
    if (!draft || !user) return;
    try { window.localStorage.setItem(saleDraftCacheKey(user.id, draft.shop_id), JSON.stringify({ draft, step })); } catch { /* Best effort draft persistence. */ }
  }

  function requestExit() {
    if (!draft || !hasSaleDraftData(draft)) {
      if (draft && user) {
        try { window.localStorage.removeItem(saleDraftCacheKey(user.id, draft.shop_id)); } catch { /* Best effort draft cleanup. */ }
      }
      navigate("/", { replace: true });
      return;
    }
    setExitSheetOpen(true);
  }

  function keepDraftAndExit() {
    persistDraft();
    setExitSheetOpen(false);
    toast.show("Draft saved");
    navigate("/", { replace: true });
  }

  function discardDraftAndExit() {
    if (draft && user) {
      try { window.localStorage.removeItem(saleDraftCacheKey(user.id, draft.shop_id)); } catch { /* Best effort draft cleanup. */ }
    }
    setExitSheetOpen(false);
    navigate("/", { replace: true });
  }

  async function refreshCategories(): Promise<void> {
    setCategories(categoryListResponseSchema.parse(await apiRequest<unknown>("/api/categories")).categories);
  }

  async function refreshLensNames(): Promise<void> {
    setLensNames(lensNameListResponseSchema.parse(await apiRequest<unknown>("/api/lens-names")).lens_names);
  }

  async function createCategory(name: string): Promise<Category> {
    const created = categorySchema.parse(await jsonRequest<unknown>("/api/categories", "POST", { name }));
    await refreshCategories();
    toast.show("Category created");
    return created;
  }

  async function renameCategory(option: CatalogOption, name: string): Promise<CatalogOption> {
    const updated = categorySchema.parse(await jsonRequest<unknown>("/api/categories", "PATCH", { id: option.id, name }));
    await refreshCategories();
    return { id: updated.id, label: updated.name };
  }

  async function createLensName(name: string): Promise<LensName> {
    const created = lensNameListResponseSchema.shape.lens_names.element.parse(await jsonRequest<unknown>("/api/lens-names", "POST", { name }));
    await refreshLensNames();
    toast.show("Lens name created");
    return created;
  }

  async function renameLensName(option: CatalogOption, name: string): Promise<CatalogOption> {
    const updated = lensNameListResponseSchema.shape.lens_names.element.parse(await jsonRequest<unknown>("/api/lens-names", "PATCH", { id: option.id, name }));
    await refreshLensNames();
    return { id: updated.id, label: updated.name };
  }

  async function useLastPrescription() {
    if (!draft?.customer) return;
    setPrescriptionBusy(true); setError(null);
    try {
      const response = await apiRequest<{ prescriptions: Array<PrescriptionInput & { id: string }> }>(`/api/customers/${draft.customer.id}/prescriptions`);
      const latest = response.prescriptions[0];
      if (!latest) { setError(null); toast.show("No saved prescription yet."); return; }
      updateDraft((current) => ({ ...current, prescription: latest, prescription_id: latest.id }));
      goToStep("payment");
    } catch (caught) { setError(caught instanceof ApiError ? errorText(caught) : null); toast.showError(caught); } finally { setPrescriptionBusy(false); }
  }

  async function savePrescription(value: PrescriptionInput) {
    if (!draft?.customer) return;
    if (!hasPrescriptionGridValues(value)) {
      updateDraft((current) => ({ ...current, prescription: null, prescription_id: null })); goToStep("payment"); return;
    }
    setPrescriptionBusy(true); setError(null);
    try {
      const savedPrescription = await jsonRequest<PrescriptionInput & { id: string }>(`/api/customers/${draft.customer.id}/prescriptions`, "POST", value);
      updateDraft((current) => ({ ...current, prescription: value, prescription_id: savedPrescription.id })); goToStep("payment");
    } catch (caught) { setError(caught instanceof ApiError ? errorText(caught) : null); toast.showError(caught); } finally { setPrescriptionBusy(false); }
  }

  async function saveSale(firstPayment: PaymentPayload | null = null): Promise<PaymentSubmissionResult> {
    if (!canStartSaleSave(saving) || !draft || !draft.customer || !selectedShop || !totals || !user) return "rejected";
    if (!selectedBillerId) {
      toast.show("Choose an active billed-by user.");
      return "rejected";
    }
    const summary = step === "payment" ? summaryValidationRef.current?.() : { discount: draft.discount, delivery_date: draft.delivery_date, notes: draft.notes };
    if (!summary) return "rejected";
    setLastPayment(firstPayment); setSaving(true); setError(null);
    try {
      const input = saleCreateSchema.safeParse({
        id: draft.id,
        shop_id: selectedShop.id,
        customer_id: draft.customer.id,
        prescription_id: draft.prescription_id,
        billed_by_user_id: selectedBillerId,
        items: draft.items.map((item) => ({ category_id: item.category_id, category_name: item.category_name, lens_name: item.lens_name.trim() || null, qty: item.qty, unit_price_paise: item.unit_price_paise, gst_rate_bp: item.gst_rate_bp })),
        discount: summary.discount,
        delivery_date: summary.delivery_date,
        notes: summary.notes || null,
        first_payment: firstPayment
      });
      if (!input.success) { setError(input.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" ")); toast.show("Fix highlighted fields."); if (input.error.issues.some((issue) => issue.path[0] === "items")) setStep("items"); return "rejected"; }
      const response = await jsonRequest<SaleResponse>("/api/sales", "POST", input.data);
      cacheSale(user.id, response); window.localStorage.removeItem(saleDraftCacheKey(user.id, draft.shop_id)); toast.show("Sale saved"); navigate(`/invoice/${response.id}`, { replace: true, state: { fromSaleWizard: true } }); return "saved";
    } catch (caught) {
      const networkFailure = isNetworkError(caught);
      setError(caught instanceof ApiError && caught.fields ? errorText(caught) : null);
      toast.showError(caught);
      return networkFailure ? "retry" : "rejected";
    } finally { setSaving(false); }
  }

  if (loading || !draft || !selectedShop || !user) return <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-sm text-muted">{shops.length === 0 && !loading ? "No shop is assigned to this account." : "Preparing sale"}</main>;
  const visibleIndex = stepLabels.findIndex((item) => item.id === step);
  const continueReason = step === "customer" && !draft.customer ? "Choose a customer to continue" : step === "items" && draft.items.length === 0 ? "Add an item to continue" : null;

  function next() {
    if (!draft) return;
    if (step === "customer" && !draft.customer) { toast.show("Fix highlighted fields."); return; }
    if (step === "items" && draft.items.length === 0) { toast.show("Fix highlighted fields."); return; }
    if (step === "prescription") {
      document.forms.namedItem("prescription")?.requestSubmit();
      return;
    }
    if (step === "payment" && !totals) { toast.show("Fix highlighted fields."); return; }
    setError(null);
    if (step === "customer") goToStep("items"); else if (step === "items") goToStep(wizardStepAfterContinue(step, requiresPrescription));
  }

  return <Page width="list" noBottomPadding className="min-h-screen bg-bg pb-28 text-fg">
     <header className="sticky top-0 z-20 border-b border-rule bg-bg"><div className="mx-auto flex min-h-16 max-w-4xl items-center gap-3 px-5 sm:px-8"><Button className="shrink-0" variant="ghost" size="icon" type="button" aria-label={step === "customer" ? "Exit sale" : "Back"} title={step === "customer" ? "Exit sale" : "Back"} onClick={step === "customer" ? requestExit : goBack}>{step === "customer" ? <X className="size-5" /> : <ArrowLeft className="size-5" />}</Button><div><p className="font-display font-bold">New sale</p><p className="text-sm text-muted">{selectedShop.name}</p>{!online ? <p className="offline-status mt-1" aria-live="polite">Offline</p> : null}</div></div></header>
    <div className="mx-auto max-w-4xl px-5 py-6 sm:px-8">
      <div className="mt-2" aria-label={`Step ${visibleIndex + 1} of 4`}><div className="flex items-center justify-between text-sm text-muted"><span>Step {visibleIndex + 1} of 4</span><span>{stepLabels[visibleIndex]?.label}</span></div><div className="mt-3 h-px bg-rule"><div className="h-px bg-fg transition-[width]" style={{ width: `${((visibleIndex + 1) / 4) * 100}%` }} /></div></div>
       {step === "customer" ? <section className="mt-8 border border-rule bg-surface p-6"><h1 className="font-display text-2xl font-bold tracking-tight">Who is this sale for?</h1><div className="mt-6"><CustomerPicker value={draft.customer} onChange={(customer) => updateDraft((current) => ({ ...current, customer, prescription_id: null, prescription: null }))} /></div></section> : null}
       {step === "customer" || step === "payment" ? <section className="mt-6 max-w-lg" aria-label="Invoice attribution">
         <Select label="Billed by" value={selectedBillerId} disabled={saving || billers.length === 0} onChange={(event) => updateDraft((current) => ({ ...current, billed_by_user_id: event.target.value }))}>
           <option value="">Choose the person preparing this bill</option>
           {selectedBillerId && !selectedBillerAvailable ? <option value={selectedBillerId}>Previously selected person — verify availability</option> : null}
           {billers.map((biller) => <option key={biller.id} value={biller.id}>{billerLabel(biller, billers.some((other) => other.id !== biller.id && other.name === biller.name))}</option>)}
         </Select>
         <p className="mt-2 text-[13px] text-muted">Choose for each new bill on a shared device. Your signed-in account still controls permissions and audit history.</p>
         {billerNotice ? <p className="mt-2 text-[13px] text-muted" role="status">{billerNotice}</p> : null}
         {selectedBillerId && !selectedBillerAvailable ? <p className="mt-2 text-sm text-danger" role="alert">This person is no longer in the current list. Choose an active person, or retry a previously submitted sale to retrieve its original invoice.</p> : null}
       </section> : null}
       {step === "items" ? <ItemsStep categories={categories} lensNames={lensNames} shop={selectedShop} userId={user.id} items={draft.items} onAdd={(item) => { updateDraft((current) => ({ ...current, items: [...current.items, item] })); toast.show("Item added"); }} onUpdate={updateItem} onRemove={removeItem} onOpenPrescription={() => goToStep("prescription")} onCreateCategory={createCategory} onRenameCategory={renameCategory} onCreateLensName={createLensName} onRenameLensName={renameLensName} /> : null}
      {step === "prescription" ? <section className="mt-8 border border-rule bg-surface p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="font-display text-2xl font-bold tracking-tight">Prescription</h1><p className="mt-2 text-sm text-muted">Optional. Add one, or skip this step.</p></div><div className="flex flex-wrap gap-2"><Button variant="secondary" type="button" disabled={prescriptionBusy || !draft.customer} onClick={() => void useLastPrescription()} loading={prescriptionBusy}>Use last prescription</Button><Button variant="ghost" type="button" disabled={prescriptionBusy} onClick={() => { updateDraft((current) => ({ ...current, prescription: null, prescription_id: null })); goToStep("payment"); }}>Skip</Button></div></div><div className="mt-6"><RxForm key={draft.prescription_id ?? "new"} initialValue={draft.prescription ?? emptyPrescription()} busy={prescriptionBusy} serverError={error} onChange={(value) => updateDraft((current) => ({ ...current, prescription: value, prescription_id: null }))} onSubmit={savePrescription} /></div></section> : null}
       {step === "payment" && totals ? <section className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]"><div className="rounded-none border border-rule bg-surface p-6"><p className="text-sm text-muted">Step {visibleIndex + 1} of 4</p><h1 className="mt-2 font-display text-2xl font-bold tracking-tight">Payment</h1><PaymentStepSummary draft={draft} validationRef={summaryValidationRef} busy={saving} totals={totals} setDiscount={(discount) => updateDraft((current) => ({ ...current, discount }))} setDeliveryDate={(delivery_date) => updateDraft((current) => ({ ...current, delivery_date }))} setNotes={(notes) => updateDraft((current) => ({ ...current, notes }))} /><PaymentPanel shop={selectedShop} totalPaise={totals.total_paise} invoiceNote={`Sale ${draft.id.slice(0, 8)}`} pendingKey={paymentCacheKey("sale", user.id, selectedShop.id, draft.id)} isAdmin={user.role === "admin"} busy={saving} error={error} initialDraft={draft.payment ?? undefined} onDraftChange={(payment) => updateDraft((current) => ({ ...current, payment }))} onConfirm={(payment) => saveSale(payment)} onSkip={() => void saveSale(null)} onBack={goBack} confirmLabel="Payment received" sticky /></div><aside className="hidden border-l border-rule pl-6 lg:block"><p className="text-sm text-muted">Live total</p><p className="mt-2 font-display text-3xl font-bold tabular-nums">{formatINR(totals.total_paise)}</p><p className="mt-6 text-sm text-muted">Balance after payment updates as you type.</p></aside></section> : null}
      </div>
    {error && step !== "prescription" ? <div className="fixed bottom-24 left-1/2 z-30 flex w-[calc(100%-2.5rem)] max-w-4xl -translate-x-1/2 items-center justify-between gap-4 rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert"><span>{error}</span>{error === "No connection — your sale is safe on this device" && step !== "payment" ? <Button className="shrink-0" variant="danger" type="button" disabled={saving} onClick={() => void saveSale(lastPayment)}>Retry</Button> : null}</div> : null}
       {step !== "payment" ? <BottomBar label="Total" value={totals ? formatINR(totals.total_paise) : "—"} action={<div className="flex flex-col items-end gap-1">{continueReason ? <span className="text-right text-[11px] text-muted">{continueReason}</span> : null}<div className="flex gap-2"><Button variant="secondary" type="button" disabled={visibleIndex === 0 || saving} onClick={goBack}>Back</Button><Button variant="primary" type="button" disabled={saving || Boolean(continueReason)} onClick={next} loading={saving}>Continue</Button></div></div>} /> : null}
      <BottomSheet open={exitSheetOpen} title="Leave sale?" onClose={() => setExitSheetOpen(false)}><p className="text-sm text-muted">Keep this draft and return home, or discard it.</p><div className="mt-6 flex flex-wrap gap-3"><Button variant="primary" type="button" autoFocus onClick={keepDraftAndExit}>Keep draft</Button><Button variant="danger-solid" type="button" onClick={discardDraftAndExit}>Discard draft</Button></div></BottomSheet>
   </Page>;
}

function blankEditor(categories: Category[], shop: PublicShop, userId: string): ItemEditorState {
  const category = categories[0];
  return { categoryId: category?.id ?? "", lensName: "", lensVisible: isLensCategory(category), priceText: "", qtyText: "1", gstText: shop.gst_applied ? readLastGstRate(userId, shop.id) : "0" };
}

function editorFromItem(item: SaleItemDraft, categories: Category[], shop: PublicShop, userId: string): ItemEditorState {
  const category = categories.find((candidate) => candidate.id === item.category_id);
  return { categoryId: item.category_id ?? "", lensName: item.lens_name, lensVisible: isLensCategory(category) || Boolean(item.lens_name), priceText: paiseToRupees(item.unit_price_paise), qtyText: String(item.qty), gstText: String(item.gst_rate_bp / 100) || (shop.gst_applied ? readLastGstRate(userId, shop.id) : "0") };
}

interface ItemsStepProps {
  categories: Category[];
  lensNames: LensName[];
  shop: PublicShop;
  userId: string;
  items: SaleItemDraft[];
  onAdd: (item: SaleItemDraft) => void;
  onUpdate: (id: string, item: SaleItemDraft) => void;
  onRemove: (id: string) => void;
  onOpenPrescription: () => void;
  onCreateCategory: (name: string) => Promise<Category>;
  onRenameCategory: (option: CatalogOption, name: string) => Promise<CatalogOption>;
  onCreateLensName: (name: string) => Promise<LensName>;
  onRenameLensName: (option: CatalogOption, name: string) => Promise<CatalogOption>;
}

function ItemsStep({ categories, lensNames, shop, userId, items, onAdd, onUpdate, onRemove, onOpenPrescription, onCreateCategory, onRenameCategory, onCreateLensName, onRenameLensName }: ItemsStepProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editor, setEditor] = useState<ItemEditorState>(() => blankEditor(categories, shop, userId));
  const validation = useSchemaForm(itemEditorFormSchema, {
    category_id: editor.categoryId,
    category_name: categories.find((category) => category.id === editor.categoryId)?.name ?? "",
    lens_name: editor.lensVisible ? editor.lensName : "",
    qty: editor.qtyText,
    unit_price_paise: editor.priceText,
    gst_rate_bp: shop.gst_applied ? editor.gstText : "0"
  });
  const categoryOptions: CatalogOption[] = categories.map((category) => ({ id: category.id, label: category.name }));
  const lensOptions: CatalogOption[] = lensNames.map((lens) => ({ id: lens.id, label: lens.name }));
  const selectedLens = lensOptions.find((option) => option.label.toLocaleLowerCase() === editor.lensName.toLocaleLowerCase()) ?? (editor.lensName ? { id: `draft-${editor.lensName}`, label: editor.lensName } : null);

  function openEditor(item?: SaleItemDraft) {
    validation.reset(); setEditingId(item?.id ?? null); setEditor(item ? editorFromItem(item, categories, shop, userId) : blankEditor(categories, shop, userId)); setEditorOpen(true);
  }

  function chooseCategory(option: CatalogOption) {
    const category = categories.find((candidate) => candidate.id === option.id);
    setEditor((current) => ({ ...current, categoryId: option.id, lensVisible: current.lensVisible || isLensCategory(category) }));
  }

  async function createLens(name: string): Promise<CatalogOption> {
    const created = await onCreateLensName(name);
    return { id: created.id, label: created.name };
  }

  const previewPrice = rupeeTextSchema.safeParse(editor.priceText);
  const previewQty = Number(editor.qtyText);
  const lineTotal = previewPrice.success && Number.isSafeInteger(previewQty) && previewQty >= 1 && previewQty <= MAX_QUANTITY
    ? formatINR(previewPrice.data * previewQty)
    : "—";

  async function saveEditor(addAnother = false) {
    const input = validation.validate();
    if (!input) return;
    const next: SaleItemDraft = { ...input, id: editingId ?? crypto.randomUUID(), lens_name: input.lens_name ?? "" };
    if (editingId) onUpdate(editingId, next); else onAdd(next);
    if (shop.gst_applied) { try { window.localStorage.setItem(gstRateCacheKey(userId, shop.id), editor.gstText || "0"); } catch { /* Best effort. */ } }
    if (addAnother) {
      setEditingId(null);
      setEditor(blankEditor(categories, shop, userId));
      validation.reset();
    } else setEditorOpen(false);
  }

  return <section className="mt-8 rounded-token border border-rule bg-surface p-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold tracking-tight">Add items</h1><p className="mt-2 text-sm text-muted">Choose a category, add an optional lens name, and enter the price.</p></div><Button variant="primary" type="button" onClick={() => openEditor()}>Add item</Button></div>
    <div className="mt-6 space-y-1">{items.length === 0 ? <EmptyState title="No items yet" description="Add an item to build this sale." /> : items.map((item) => <article className="flex min-h-16 items-center justify-between gap-4 border-b border-rule px-1 py-3 focus-within:bg-surface" key={item.id} onClick={() => openEditor(item)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openEditor(item); } }} role="button" tabIndex={0}><div className="min-w-0"><p className="truncate font-medium">{item.category_name}</p>{item.lens_name ? <p className="truncate text-sm text-muted">{item.lens_name}</p> : null}<p className="mt-1 text-xs text-muted">{item.qty} × {formatINR(item.unit_price_paise)}</p></div><div className="flex shrink-0 items-center gap-3"><span className="font-semibold">{formatINR(item.unit_price_paise * item.qty)}</span><Button className="px-0 text-sm" variant="ghost" type="button" onClick={(event) => { event.stopPropagation(); onRemove(item.id); }}>Remove</Button></div></article>)}</div>
    <Button className="mt-6" variant="ghost" type="button" onClick={onOpenPrescription}>Add prescription anyway</Button>
    <BottomSheet open={editorOpen} title={editingId ? "Edit item" : "Add item"} onClose={() => setEditorOpen(false)} className="sm:max-w-[480px]"><form {...validation.formProps} className="space-y-4" onSubmit={(event) => { event.preventDefault(); void saveEditor(false); }}>
       <CreatableCombobox {...validation.field("category_id")} validationAliases="category_name" error={validation.errors.category_id ?? validation.errors.category_name} label="Category" value={categoryOptions.find((option) => option.id === editor.categoryId) ?? null} options={categoryOptions} placeholder="Select category" createLabel="Add category" recentKey={`catalog:${userId}:${shop.id}:category`} canCreate canRename onQueryChange={(query) => { const match = categoryOptions.find((option) => option.label.toLocaleLowerCase() === query.trim().toLocaleLowerCase()); setEditor((current) => ({ ...current, categoryId: match?.id ?? "", lensVisible: current.lensVisible || Boolean(query.toLocaleLowerCase().includes("lens")) })); }} onChange={chooseCategory} onCreate={async (name) => { const created = await onCreateCategory(name); return { id: created.id, label: created.name }; }} onRename={onRenameCategory} />
       <div>{editor.lensVisible ? <CreatableCombobox {...validation.field("lens_name")} label="Lens name" value={selectedLens} options={lensOptions} placeholder="Select lens name" createLabel="Add lens name" recentKey={`catalog:${userId}:${shop.id}:lens`} canCreate canRename onQueryChange={(query) => setEditor((current) => ({ ...current, lensName: query }))} onChange={(option) => setEditor((current) => ({ ...current, lensName: option.label }))} onCreate={createLens} onRename={onRenameLensName} /> : <Button className="px-0" variant="link" type="button" onClick={() => setEditor((current) => ({ ...current, lensVisible: true }))}>+ Lens name</Button>}</div>
       <div className="grid gap-4 sm:grid-cols-2"><Input {...validation.field("unit_price_paise")} label="Price" inputMode="decimal" maxLength={32} type="text" required prefix="₹" value={editor.priceText} onChange={(event) => setEditor((current) => ({ ...current, priceText: event.target.value }))} /><div data-validation-field="qty"><span className="text-[13px] font-medium text-muted">Quantity</span><div className="mt-2 flex h-12 items-center border border-rule bg-surface"><Button variant="ghost" type="button" aria-label="Decrease quantity" onClick={() => setEditor((current) => ({ ...current, qtyText: String(Math.max(1, Number(current.qtyText || 1) - 1)) }))}>−</Button><span className="flex-1 text-center tabular-nums">{editor.qtyText || "1"}</span><Button variant="ghost" type="button" aria-label="Increase quantity" onClick={() => setEditor((current) => ({ ...current, qtyText: String(Math.min(MAX_QUANTITY, Number(current.qtyText || 1) + 1)) }))}>+</Button></div>{validation.errors.qty ? <p className="mt-1 text-[13px] text-danger" role="alert">{validation.errors.qty}</p> : null}</div></div>
       {shop.gst_applied ? <Input {...validation.field("gst_rate_bp")} label="GST %" inputMode="decimal" maxLength={32} type="text" value={editor.gstText} onChange={(event) => setEditor((current) => ({ ...current, gstText: event.target.value }))} /> : null}
       <div className="flex items-center justify-between border-y border-rule py-3 text-sm"><span className="text-muted">Line total</span><strong>{lineTotal}</strong></div>
       <div className="sticky bottom-[-20px] flex gap-2 border-t border-rule bg-bg py-4"><Button className="flex-1" variant="secondary" type="button" onClick={() => void saveEditor(true)}>{editingId ? "Save and add another" : "Add and add another"}</Button><Button className="flex-1" variant="primary" type="submit">{editingId ? "Save item" : "Add item"}</Button></div>
     </form></BottomSheet>
  </section>;
}

const summaryFormSchema = z.object({ discount: discountFormSchema, delivery_date: deliveryDateSchema.nullable(), notes: saleCreateSchema.shape.notes });
type SaleSummaryInput = z.output<typeof summaryFormSchema>;

function PaymentStepSummary({ draft, totals, setDiscount, setDeliveryDate, setNotes, validationRef, busy }: { draft: SaleDraft; totals: ReturnType<typeof calculateSaleTotals>; setDiscount: (discount: SaleDiscount) => void; setDeliveryDate: (deliveryDate: string | null) => void; setNotes: (notes: string) => void; validationRef: RefObject<(() => SaleSummaryInput | null) | null>; busy: boolean }) {
  const [discountText, setDiscountText] = useState(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100));
  const [noteOpen, setNoteOpen] = useState(Boolean(draft.notes));
  const subtotal = draft.items.reduce((sum, item) => sum + item.qty * item.unit_price_paise, 0);
  const validation = useSchemaForm(summaryFormSchema, { discount: { type: draft.discount.type, value: discountText, subtotal_paise: subtotal }, delivery_date: draft.delivery_date, notes: draft.notes });
  useEffect(() => { validationRef.current = () => { const input = validation.validate(); if (!input) { setNoteOpen(true); requestAnimationFrame(() => focusFirstError(validation.ref.current, validation.allErrors)); } return input; }; return () => { validationRef.current = null; }; });
  function updateDiscountType(type: SaleDiscount["type"]) { setDiscountText("0"); setDiscount(type === "amount" ? { type: "amount", amount_paise: 0 } : { type: "percent", percent_bp: 0 }); }
  function updateDiscountValue(value: string) { setDiscountText(value); const parsed = discountFormSchema.safeParse({ type: draft.discount.type, value, subtotal_paise: subtotal }); if (parsed.success) setDiscount(parsed.data); }
  return <form {...validation.formProps} className="mt-6 space-y-5" onSubmit={(event) => { event.preventDefault(); validation.validate(); }}>
    <div className="divide-y divide-rule border-y border-rule">{totals.lines.map((line) => <div className="flex justify-between gap-4 py-3 text-sm" key={`${line.id ?? "item"}-${line.category_name}`}><span>{line.category_name}{lensNameFromDetails(line.details_json) ? ` · ${lensNameFromDetails(line.details_json)}` : ""} × {line.qty}</span><span className="font-medium">{formatINR(line.line_total_paise)}</span></div>)}</div>
    <fieldset disabled={busy} className="space-y-5"><div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium text-fg"><span className="text-[13px] font-medium text-muted">Discount type</span><select name="discount.type" onBlur={validation.field("discount.type").onBlur} className="mt-2 h-11 w-full rounded-none border border-rule bg-surface px-3 text-sm text-fg" value={draft.discount.type} onChange={(event) => updateDiscountType(event.target.value as SaleDiscount["type"])}><option value="amount">Amount</option><option value="percent">Percent</option></select>{validation.errors["discount.type"] ? <span className="text-sm text-danger">{validation.errors["discount.type"]}</span> : null}</label><Input {...validation.field("discount.value")} label={`Discount ${draft.discount.type === "amount" ? "(₹)" : "(%)"}`} controlSize="sm" type="text" inputMode="decimal" maxLength={32} value={discountText} onChange={(event) => updateDiscountValue(event.target.value)} /></div>
    <Input {...validation.field("delivery_date")} label="Delivery date" controlSize="sm" type="date" value={draft.delivery_date ?? ""} onChange={(event) => setDeliveryDate(event.target.value || null)} />
    <div className="border-y border-rule"><Button className="w-full justify-between px-0" variant="ghost" type="button" onClick={() => setNoteOpen((value) => !value)}>Add note <span aria-hidden="true">{noteOpen ? "−" : "+"}</span></Button>{noteOpen || validation.errors.notes ? <Textarea {...validation.field("notes")} wrapperClassName="pb-4" label="Note" controlSize="sm" maxLength={500} value={draft.notes} onChange={(event) => setNotes(event.target.value)} /> : null}</div></fieldset>
    <div className="flex justify-between gap-4 text-sm"><span className="text-muted">Total</span><span className="font-semibold">{formatINR(totals.total_paise)}</span></div>
  </form>;
}
