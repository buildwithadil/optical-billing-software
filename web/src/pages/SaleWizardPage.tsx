import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { catalogResponseSchema, type CatalogResponse, type Customer, type Product, type PublicShop } from "../../../shared/schemas";
import { calculateSaleTotals, type SaleDiscount, type SaleLineInput } from "../../../shared/totals";
import { formatINR, paiseToRupees, rupeesToPaise } from "../../../shared/money";
import { emptyPrescription, RxForm } from "../components/RxForm";
import { CustomerPicker } from "../components/CustomerPicker";
import { PaymentPanel, type PaymentPayload, type PaymentSubmissionResult } from "../components/PaymentPanel";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { cacheSale, type SaleResponse } from "../lib/sales";
import type { PrescriptionInput } from "../../../shared/rx";

type WizardStep = "customer" | "items" | "prescription" | "review" | "payment";

interface SaleItemDraft {
  product_id: string;
  qty: number;
  details: Record<string, string>;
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

const DRAFT_KEY = "optical-pos-sale-draft";
const stepLabels: Array<{ id: WizardStep; label: string }> = [
  { id: "customer", label: "Customer" },
  { id: "items", label: "Items" },
  { id: "prescription", label: "Prescription" },
  { id: "review", label: "Review" },
  { id: "payment", label: "Save" }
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

function readDraft(shops: PublicShop[]): RestoredDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaleDraft;
    const stored = parsed && typeof parsed === "object" && "draft" in parsed
      ? parsed as SaleDraft & { draft?: SaleDraft; step?: WizardStep }
      : { draft: parsed, step: "customer" as WizardStep };
    if (!stored.draft?.id || !stored.draft.shop_id || !shops.some((shop) => shop.id === stored.draft?.shop_id)) return null;
    const validSteps: WizardStep[] = ["customer", "items", "prescription", "review", "payment"];
    return { draft: stored.draft, step: validSteps.includes(stored.step ?? "customer") ? stored.step ?? "customer" : "customer" };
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

function isNetworkError(error: unknown): boolean {
  return !(error instanceof ApiError);
}

function hasLocalValue(key: string): boolean {
  try { return Boolean(window.localStorage.getItem(key)); } catch { return false; }
}

function percentToBasisPoints(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/u.exec(value.trim());
  if (!match) return null;
  const whole = Number(match[1]);
  const decimals = Number((match[2] ?? "").padEnd(2, "0"));
  const result = whole * 100 + decimals;
  return Number.isSafeInteger(result) && result >= 0 && result <= 10000 ? result : null;
}

export function SaleWizardPage() {
  const navigate = useNavigate();
  const { shops, user } = useAuth();
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [draft, setDraft] = useState<SaleDraft | null>(null);
  const [step, setStep] = useState<WizardStep>("customer");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [prescriptionBusy, setPrescriptionBusy] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [lastPayment, setLastPayment] = useState<PaymentPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<unknown>("/api/catalog")
      .then((payload) => {
        if (cancelled) return;
        const nextCatalog = catalogResponseSchema.parse(payload);
        setCatalog(nextCatalog);
        setSelectedCategoryId(nextCatalog.categories[0]?.id ?? "");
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
    if (shops.length === 0 || draft) return;
    const restored = readDraft(shops);
    setDraft(restored?.draft ?? newDraft(shops[0].id));
    if (restored) setStep(restored.step);
  }, [shops, draft]);

  useEffect(() => {
    if (!draft) return;
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ draft, step }));
    } catch {
      // A private browsing quota error must not prevent a sale from being saved online.
    }
  }, [draft, step]);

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

  const selectedShop = shops.find((shop) => shop.id === draft?.shop_id) ?? shops[0] ?? null;
  const paymentPending = Boolean(draft && hasLocalValue(`optical-pos-sale-payment:${draft.id}`));
  const products = catalog?.products ?? [];
  const categories = catalog?.categories ?? [];
  const currentProduct = products.find((product) => product.id === selectedProductId) ?? null;
  const requiresPrescription = Boolean(draft && draft.items.some((item) => {
    const product = products.find((candidate) => candidate.id === item.product_id);
    return product ? categories.find((category) => category.id === product.category_id)?.requires_rx : false;
  }));

  const totals = useMemo(() => {
    if (!draft || !selectedShop) return null;
    const lines: SaleLineInput[] = draft.items.flatMap((item) => {
      const product = products.find((candidate) => candidate.id === item.product_id);
      const category = product ? categories.find((candidate) => candidate.id === product.category_id) : null;
      if (!product || !category) return [];
      return [{
        product_id: product.id,
        category_id: category.id,
        category_name: category.name,
        name: product.name,
        details_json: JSON.stringify(item.details),
        qty: item.qty,
        unit_price_paise: product.default_price_paise,
        hsn: selectedShop.gst_applied ? product.hsn ?? category.hsn : null,
        gst_rate_bp: selectedShop.gst_applied ? product.gst_rate_bp ?? category.gst_rate_bp : 0
      }];
    });
    if (lines.length === 0) return null;
    const isIgst = Boolean(selectedShop.state_code && draft.customer?.state_code && selectedShop.state_code !== draft.customer.state_code);
    return calculateSaleTotals({
      lines,
      discount: draft.discount,
      gst_applied: selectedShop.gst_applied,
      tax_inclusive: selectedShop.tax_inclusive,
      tax_split: isIgst ? "igst" : "cgst_sgst"
    });
  }, [categories, draft, products, selectedShop]);

  function updateDraft(updater: (current: SaleDraft) => SaleDraft) {
    setDraft((current) => current ? updater(current) : current);
  }

  function addItem() {
    if (!selectedProductId) return;
    updateDraft((current) => {
      const existing = current.items.find((item) => item.product_id === selectedProductId);
      if (existing) {
        return {
          ...current,
          items: current.items.map((item) => item.product_id === selectedProductId ? { ...item, qty: item.qty + 1 } : item)
        };
      }
      return { ...current, items: [...current.items, { product_id: selectedProductId, qty: 1, details: {} }] };
    });
  }

  function removeItem(productId: string) {
    updateDraft((current) => ({ ...current, items: current.items.filter((item) => item.product_id !== productId) }));
  }

  function updateItem(productId: string, patch: Partial<SaleItemDraft>) {
    updateDraft((current) => ({
      ...current,
      items: current.items.map((item) => item.product_id === productId ? { ...item, ...patch } : item)
    }));
  }

  async function useLastPrescription() {
    if (!draft?.customer) return;
    setPrescriptionBusy(true);
    setError(null);
    try {
      const response = await apiRequest<{ prescriptions: Array<PrescriptionInput & { id: string }> }>(`/api/customers/${draft.customer.id}/prescriptions`);
      const latest = response.prescriptions[0];
      if (!latest) {
        setError("This customer has no saved prescription yet.");
        return;
      }
      updateDraft((current) => ({ ...current, prescription: latest, prescription_id: latest.id }));
      setStep("review");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPrescriptionBusy(false);
    }
  }

  async function savePrescription(value: PrescriptionInput) {
    if (!draft?.customer) return;
    setPrescriptionBusy(true);
    setError(null);
    try {
      const savedPrescription = await jsonRequest<PrescriptionInput & { id: string }>(`/api/customers/${draft.customer.id}/prescriptions`, "POST", value);
      updateDraft((current) => ({ ...current, prescription: value, prescription_id: savedPrescription.id }));
      setStep("review");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPrescriptionBusy(false);
    }
  }

  async function saveSale(firstPayment: PaymentPayload | null = null): Promise<PaymentSubmissionResult> {
    if (!draft || !draft.customer || !selectedShop || !totals) return "rejected";
    setLastPayment(firstPayment);
    setSaving(true);
    setError(null);
    try {
      const response = await jsonRequest<SaleResponse>("/api/sales", "POST", {
        id: draft.id,
        shop_id: draft.shop_id,
        customer_id: draft.customer.id,
        prescription_id: draft.prescription_id,
        items: draft.items,
        discount: draft.discount,
        notes: draft.notes || null,
        first_payment: firstPayment
      });
      cacheSale(response);
      window.localStorage.removeItem(DRAFT_KEY);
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

  if (loading || !draft || !selectedShop) {
    return <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-sm text-muted">{shops.length === 0 && !loading ? "No shop is assigned to this account." : "Preparing sale…"}</main>;
  }
  const activeDraft = draft;
  const visibleIndex = stepLabels.findIndex((item) => item.id === step);

  function next() {
    if (step === "customer" && !activeDraft.customer) {
      setError("Choose a customer to continue.");
      return;
    }
    if (step === "items" && activeDraft.items.length === 0) {
      setError("Add at least one item to continue.");
      return;
    }
    if (step === "prescription" && requiresPrescription && !activeDraft.prescription_id) {
      setError("Add a prescription or use the customer's last prescription to continue.");
      return;
    }
    setError(null);
    if (step === "customer") setStep("items");
    else if (step === "items") setStep(requiresPrescription ? "prescription" : "review");
    else if (step === "prescription") setStep("review");
    else if (step === "review") setStep("payment");
  }

  return (
    <main className="min-h-screen bg-bg pb-28 text-text">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-8">
          <div><p className="text-sm font-medium text-muted">New sale</p><p className="font-semibold">{selectedShop.name}</p><p className={`mt-1 text-xs ${online ? "text-success" : "text-danger"}`} aria-live="polite">{online ? "Online" : "Offline — draft is saved on this device"}</p></div>
          <button className="min-h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => navigate("/")}>Exit</button>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-5 py-6 sm:px-8">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {stepLabels.map((item, index) => (
            <button
              key={item.id}
              className={`rounded-token px-2 py-3 text-center text-xs font-medium ${index <= visibleIndex ? "bg-accent/10 text-accent" : "bg-surface text-muted"}`}
              type="button"
              onClick={() => index <= visibleIndex ? setStep(item.id) : undefined}
            >
              {index + 1}. {item.label}
            </button>
          ))}
        </div>

        {shops.length > 1 ? (
          <label className="mt-6 block text-sm font-medium">Shop
            <select className="mt-2 h-11 w-full rounded-token border border-border bg-surface px-3" value={draft.shop_id} onChange={(event) => updateDraft((current) => ({ ...current, shop_id: event.target.value }))}>
              {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
            </select>
          </label>
        ) : null}

        {step === "customer" ? (
          <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft">
            <h1 className="text-2xl font-semibold tracking-tight">Who is this sale for?</h1>
            <p className="mt-2 text-sm text-muted">Search an existing customer or add one with two fields.</p>
            <div className="mt-6"><CustomerPicker value={draft.customer} onChange={(customer) => updateDraft((current) => ({ ...current, customer, prescription_id: null, prescription: null }))} /></div>
          </section>
        ) : null}

        {step === "items" ? (
          <ItemsStep
            categories={categories}
            products={products}
            options={catalog?.catalog_options ?? { lensTypes: [], indexes: [], coatings: [] }}
            selectedCategoryId={selectedCategoryId}
            setSelectedCategoryId={setSelectedCategoryId}
            selectedProductId={selectedProductId}
            setSelectedProductId={setSelectedProductId}
            items={draft.items}
            addItem={addItem}
            removeItem={removeItem}
            updateItem={updateItem}
            onOpenPrescription={() => { setError(null); setStep("prescription"); }}
          />
        ) : null}

        {step === "prescription" ? (
          <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h1 className="text-2xl font-semibold tracking-tight">Prescription</h1><p className="mt-2 text-sm text-muted">{requiresPrescription ? "A selected item needs this prescription." : "Optional for this sale. Existing records stay immutable."}</p></div>
              <button className="min-h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" disabled={prescriptionBusy || !draft.customer} onClick={() => void useLastPrescription()}>{prescriptionBusy ? "Loading…" : "Use last prescription"}</button>
            </div>
            <div className="mt-6"><RxForm key={draft.prescription_id ?? "new"} initialValue={draft.prescription ?? emptyPrescription()} busy={prescriptionBusy} serverError={error} onChange={(value) => updateDraft((current) => ({ ...current, prescription: value, prescription_id: null }))} onSubmit={savePrescription} /></div>
          </section>
        ) : null}

        {step === "review" ? <ReviewStep draft={draft} shop={selectedShop} totals={totals} setDiscount={(discount) => updateDraft((current) => ({ ...current, discount }))} setNotes={(notes) => updateDraft((current) => ({ ...current, notes }))} /> : null}

        {step === "payment" && totals ? (
          <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft">
            <h1 className="text-2xl font-semibold tracking-tight">Payment</h1>
            <p className="mt-2 text-sm leading-6 text-muted">Confirm cash or UPI only after the payment is received. You can also save this sale unpaid.</p>
            <PaymentPanel
              shop={selectedShop}
              totalPaise={totals.total_paise}
               invoiceNote={`Sale ${draft.id.slice(0, 8)}`}
               pendingKey={`optical-pos-sale-payment:${draft.id}`}
               isAdmin={user?.role === "admin"}
               busy={saving}
               error={error}
              onConfirm={(payment) => saveSale(payment)}
              onSkip={() => void saveSale(null)}
              confirmLabel="Payment received"
            />
          </section>
        ) : null}
      </div>

      {error && step !== "prescription" ? (
        <div className="fixed bottom-24 left-1/2 z-30 flex w-[calc(100%-2.5rem)] max-w-4xl -translate-x-1/2 items-center justify-between gap-4 rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger shadow-soft" role="alert">
          <span>{error}</span>
           {error === "No connection — your sale is safe on this device" && step !== "payment" ? <button className="shrink-0 rounded-token border border-danger/30 px-3 py-2 font-medium hover:bg-danger/10" type="button" disabled={saving} onClick={() => void saveSale(lastPayment)}>Retry</button> : null}
        </div>
      ) : null}

      <div className="fixed bottom-0 left-0 right-0 z-20 border-t border-border bg-surface/90 px-5 py-4 shadow-soft backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <div><p className="text-xs text-muted">{totals ? `${totals.lines.length} item${totals.lines.length === 1 ? "" : "s"}` : "Sale total"}</p><p className="text-xl font-semibold">{totals ? formatINR(totals.total_paise) : "—"}</p></div>
          <div className="flex gap-2">
            <button className="min-h-12 rounded-token border border-border px-5 text-sm font-medium hover:bg-bg" type="button" disabled={visibleIndex === 0 || saving} onClick={() => setStep(stepLabels[Math.max(0, visibleIndex - 1)].id)}>Back</button>
            {step === "payment" ? <button className="min-h-12 rounded-token bg-accent px-5 text-sm font-medium text-accent-contrast disabled:opacity-60" type="button" disabled={saving || !totals || paymentPending} onClick={() => void saveSale()}>{saving ? "Saving…" : paymentPending ? "Retry payment above" : "Save as unpaid"}</button> : <button className="min-h-12 rounded-token bg-accent px-5 text-sm font-medium text-accent-contrast disabled:opacity-60" type="button" disabled={saving || (step === "review" && !totals)} onClick={next}>{saving ? "Saving…" : "Continue"}</button>}
          </div>
        </div>
      </div>
    </main>
  );
}

function ItemsStep({
  categories,
  products,
  options,
  selectedCategoryId,
  setSelectedCategoryId,
  selectedProductId,
  setSelectedProductId,
  items,
  addItem,
  removeItem,
  updateItem,
  onOpenPrescription
}: {
  categories: CatalogResponse["categories"];
  products: Product[];
  options: CatalogResponse["catalog_options"];
  selectedCategoryId: string;
  setSelectedCategoryId: (id: string) => void;
  selectedProductId: string;
  setSelectedProductId: (id: string) => void;
  items: SaleItemDraft[];
  addItem: () => void;
  removeItem: (id: string) => void;
  updateItem: (id: string, patch: Partial<SaleItemDraft>) => void;
  onOpenPrescription: () => void;
}) {
  const selectedProducts = products.filter((product) => product.category_id === selectedCategoryId);

  function toggleDetail(item: SaleItemDraft, key: string, value: string) {
    updateItem(item.product_id, { details: { ...item.details, [key]: item.details[key] === value ? "" : value } });
  }

  function detailsFor(product: Product, item: SaleItemDraft) {
    const category = categories.find((candidate) => candidate.id === product.category_id);
    if (category?.kind !== "lens") return null;
    const groups: Array<[string, string, string[]]> = [["Lens type", "lens_type", options.lensTypes], ["Index", "index", options.indexes], ["Coating", "coating", options.coatings]];
    return <div className="mt-4 space-y-3 rounded-token border border-border bg-bg/50 p-4"><p className="text-sm font-medium">Lens details</p>{groups.map(([label, key, values]) => <div key={key}><p className="text-xs text-muted">{label}</p><div className="mt-2 flex flex-wrap gap-2">{values.map((value) => <button key={value} className={`rounded-full border px-3 py-2 text-xs ${item.details[key] === value ? "border-accent bg-accent/10 text-accent" : "border-border hover:border-accent hover:text-accent"}`} type="button" onClick={() => toggleDetail(item, key, value)}>{value}</button>)}</div></div>)}</div>;
  }

  return (
    <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft">
      <h1 className="text-2xl font-semibold tracking-tight">Add items</h1>
      <p className="mt-2 text-sm text-muted">Choose a category, product, and quantity. Prices come from the server catalog.</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">Category<select className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-3" value={selectedCategoryId} onChange={(event) => { setSelectedCategoryId(event.target.value); setSelectedProductId(""); }}>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label className="text-sm font-medium">Product<select className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-3" value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)}><option value="">Choose product</option>{selectedProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {formatINR(product.default_price_paise)}</option>)}</select></label>
      </div>
      <button className="mt-4 min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast disabled:opacity-50" type="button" disabled={!selectedProductId} onClick={addItem}>Add item</button>

      <div className="mt-6 space-y-4">
        {items.length === 0 ? <p className="rounded-token border border-dashed border-border p-5 text-sm text-muted">No items yet.</p> : items.map((item) => {
          const product = products.find((candidate) => candidate.id === item.product_id);
          if (!product) return null;
          return <article className="rounded-token border border-border bg-bg/40 p-4" key={item.product_id}><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="font-medium">{product.name}</p><p className="mt-1 text-sm text-muted">{formatINR(product.default_price_paise)} each</p></div><button className="text-sm font-medium text-danger" type="button" onClick={() => removeItem(item.product_id)}>Remove</button></div><div className="mt-4 flex items-center gap-3"><label className="text-sm font-medium">Qty<input className="ml-2 h-11 w-20 rounded-token border border-border bg-surface px-3 text-center" type="number" min="1" max="10000" inputMode="numeric" value={item.qty} onChange={(event) => updateItem(item.product_id, { qty: Math.max(1, Math.min(10000, Math.trunc(Number(event.target.value) || 1))) })} /></label><span className="ml-auto font-semibold">{formatINR(product.default_price_paise * item.qty)}</span></div>{detailsFor(product, item)}</article>;
        })}
      </div>
      <button className="mt-6 min-h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={onOpenPrescription}>Add prescription anyway</button>
    </section>
  );
}

function ReviewStep({ draft, shop, totals, setDiscount, setNotes }: { draft: SaleDraft; shop: PublicShop; totals: ReturnType<typeof calculateSaleTotals> | null; setDiscount: (discount: SaleDiscount) => void; setNotes: (notes: string) => void }) {
  const [discountText, setDiscountText] = useState(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100));

  useEffect(() => {
    setDiscountText(draft.discount.type === "amount" ? paiseToRupees(draft.discount.amount_paise) : String(draft.discount.percent_bp / 100));
  }, [draft.discount]);

  function updateDiscountType(type: SaleDiscount["type"]) {
    setDiscountText("0");
    setDiscount(type === "amount" ? { type: "amount", amount_paise: 0 } : { type: "percent", percent_bp: 0 });
  }

  function updateDiscountValue(value: string) {
    setDiscountText(value);
    if (draft.discount.type === "amount") {
      try { setDiscount({ type: "amount", amount_paise: rupeesToPaise(value) }); } catch { /* Keep the input editable until it is a valid amount. */ }
    } else {
      const percent = percentToBasisPoints(value);
      if (percent !== null) setDiscount({ type: "percent", percent_bp: percent });
    }
  }

  return <section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft"><h1 className="text-2xl font-semibold tracking-tight">Review sale</h1><p className="mt-2 text-sm text-muted">Check the server-authoritative preview before saving this invoice as unpaid.</p><div className="mt-6 rounded-token border border-border bg-bg/50 p-4"><p className="font-medium">{draft.customer?.name}</p><p className="mt-1 text-sm text-muted">{draft.customer?.phone} · {shop.name}</p></div><div className="mt-5 divide-y divide-border">{totals?.lines.map((line) => <div className="flex justify-between gap-4 py-3 text-sm" key={`${line.product_id}-${line.name}`}><span>{line.name} × {line.qty}{line.discount_paise > 0 ? <span className="ml-2 text-xs text-muted">− {formatINR(line.discount_paise)}</span> : null}</span><span className="font-medium">{formatINR(line.line_total_paise)}</span></div>)}</div><div className="mt-6 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Discount type<select className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" value={draft.discount.type} onChange={(event) => updateDiscountType(event.target.value as SaleDiscount["type"])}><option value="amount">Amount</option><option value="percent">Percent</option></select></label><label className="text-sm font-medium">Discount {draft.discount.type === "amount" ? "(₹)" : "(%)"}<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" type="text" inputMode="decimal" min="0" value={discountText} onChange={(event) => updateDiscountValue(event.target.value)} /></label></div><label className="mt-4 block text-sm font-medium">Notes<textarea className="mt-2 min-h-20 w-full rounded-token border border-border bg-bg px-3 py-2" maxLength={2000} value={draft.notes} onChange={(event) => setNotes(event.target.value)} /></label>{totals ? <div className="mt-6 space-y-2 border-t border-border pt-5 text-sm"><div className="flex justify-between gap-4"><span className="text-muted">Subtotal</span><span>{formatINR(totals.subtotal_paise)}</span></div><div className="flex justify-between gap-4"><span className="text-muted">Discount</span><span>− {formatINR(totals.discount_paise)}</span></div>{shop.gst_applied ? <><div className="flex justify-between gap-4"><span className="text-muted">Taxable value</span><span>{formatINR(totals.taxable_paise)}</span></div><div className="flex justify-between gap-4"><span className="text-muted">CGST</span><span>{formatINR(totals.cgst_paise)}</span></div><div className="flex justify-between gap-4"><span className="text-muted">SGST</span><span>{formatINR(totals.sgst_paise)}</span></div><div className="flex justify-between gap-4"><span className="text-muted">IGST</span><span>{formatINR(totals.igst_paise)}</span></div></> : null}<div className="flex justify-between gap-4"><span className="text-muted">Round-off</span><span>{totals.round_off_paise < 0 ? "−" : ""}{formatINR(Math.abs(totals.round_off_paise))}</span></div><div className="flex justify-between gap-4 pt-2 text-lg font-semibold"><span>Total</span><span>{formatINR(totals.total_paise)}</span></div></div> : null}</section>;
}
