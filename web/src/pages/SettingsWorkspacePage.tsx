import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { defaultTheme, shopInputSchema, type Shop, type ShopInput } from "../../../shared/schemas";
import { ApiError, deleteRequest, jsonRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { BottomSheet, Button, Field, FileInput, Input, Page, Select, Textarea } from "../components/ui";

type SettingsSection = "home" | "shops" | "users" | "categories" | "branding" | "data";
const sections: Array<{ id: Exclude<SettingsSection, "home">; label: string; path: string }> = [
  { id: "shops", label: "Shops", path: "/settings/shops" },
  { id: "users", label: "Users", path: "/settings/users" },
  { id: "categories", label: "Categories", path: "/settings/categories" },
  { id: "branding", label: "Branding", path: "/settings/branding" },
  { id: "data", label: "Data & audit", path: "/settings/data-audit" }
];

function errorText(error: unknown): string { return error instanceof ApiError ? error.message : "Something went wrong. Please try again."; }

function blankShop(): ShopInput {
  return { name: "", legal_name: null, address: null, city: null, state: null, state_code: null, pincode: null, phone: null, email: null, gstin: null, tax_inclusive: true, upi_vpa: null, upi_payee_name: null, invoice_prefix: "SHOP", invoice_format: "{PREFIX}/{FY}/{SEQ4}", logo_data_url: null, invoice_accent: null, invoice_header: null, invoice_footer: null, invoice_terms: null, paper_size: "A4", active: true };
}

function shopDraft(shop: Shop | null): ShopInput {
  if (!shop) return blankShop();
  return { name: shop.name, legal_name: shop.legal_name, address: shop.address, city: shop.city, state: shop.state, state_code: shop.state_code, pincode: shop.pincode, phone: shop.phone, email: shop.email, gstin: shop.gstin, tax_inclusive: shop.tax_inclusive, upi_vpa: shop.upi_vpa, upi_payee_name: shop.upi_payee_name, invoice_prefix: shop.invoice_prefix, invoice_format: shop.invoice_format, logo_data_url: shop.logo_data_url, invoice_accent: shop.invoice_accent, invoice_header: shop.invoice_header, invoice_footer: shop.invoice_footer, invoice_terms: shop.invoice_terms, paper_size: shop.paper_size, active: shop.active };
}

async function resizeLogo(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = source; await image.decode();
    const scale = Math.min(1, 300 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d"); if (!context) throw new Error("Your browser cannot resize this image");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.72, 0.58, 0.45, 0.32]) { const data = canvas.toDataURL("image/jpeg", quality); if (data.length <= 150 * 1024) return data; }
    throw new Error("Please choose a smaller logo image");
  } finally { URL.revokeObjectURL(source); }
}

function LogoPicker({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function select(event: ChangeEvent<HTMLInputElement>) { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; setBusy(true); setError(null); try { onChange(await resizeLogo(file)); } catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to read this image"); } finally { setBusy(false); } }
  return <div className="flex flex-wrap items-center gap-4"><div className="flex h-16 w-16 items-center justify-center overflow-hidden border border-rule bg-bg">{value ? <img className="max-h-full max-w-full object-contain" src={value} alt="Selected logo" /> : <span className="text-xs text-muted">No logo</span>}</div><div><FileInput accept="image/png,image/jpeg,image/webp" onChange={(event) => void select(event)} disabled={busy}>{busy ? "Resizing…" : "Choose logo"}</FileInput>{value ? <Button className="ml-2" size="inline" variant="link" type="button" onClick={() => onChange(null)}>Remove</Button> : null}{error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}</div></div>;
}

function Group({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return <details className="border-b border-rule pb-5 open:pb-6 md:block md:border-0 md:pb-0" open={open}><summary className="cursor-pointer list-none py-4 text-xs font-semibold text-muted marker:hidden md:cursor-default md:py-0 md:text-sm md:text-fg">{title}<ChevronRight className="float-right mt-0.5 size-4 md:hidden" /></summary><div className="space-y-4 pt-2 md:pt-4">{children}</div></details>;
}

function ShopDeleteSheet({ shop, open, busy, onClose, onDelete, onArchive }: { shop: Shop; open: boolean; busy: boolean; onClose: () => void; onDelete: () => Promise<void>; onArchive: () => Promise<void> }) {
  const [confirmation, setConfirmation] = useState("");
  useEffect(() => { if (!open) setConfirmation(""); }, [open]);
  const matches = confirmation.trim() === shop.name;
  return <BottomSheet open={open} title={shop.active ? "Archive or delete shop" : "Unarchive or delete shop"} onClose={onClose}>
    <div className="space-y-4"><p className="text-sm text-muted">Type <span className="font-semibold text-fg">{shop.name}</span> to confirm a shop change.</p><Input label="Shop name" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoFocus />
      <div className="flex flex-wrap gap-3"><Button variant="secondary" type="button" disabled={!matches || busy} loading={busy} onClick={() => void onArchive()}>{shop.active ? "Archive shop" : "Unarchive shop"}</Button><Button variant="danger-solid" type="button" disabled={!matches || busy} onClick={() => void onDelete()}>Delete shop</Button></div>
    </div>
  </BottomSheet>;
}

function ShopsSection({ shops, onChange, notify }: { shops: Shop[]; onChange: () => Promise<void>; notify: (message: string) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(shops[0]?.id ?? null); const [draft, setDraft] = useState<ShopInput>(() => shopDraft(shops[0] ?? null)); const [isNew, setIsNew] = useState(shops.length === 0); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [dirty, setDirty] = useState(false); const [confirmOpen, setConfirmOpen] = useState(false);
  const selected = selectedId ? shops.find((shop) => shop.id === selectedId) ?? null : null;
  useEffect(() => { if (!dirty) setDraft(shopDraft(selected)); }, [selectedId, shops]);
  useEffect(() => { const handler = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } }; window.addEventListener("beforeunload", handler); return () => window.removeEventListener("beforeunload", handler); }, [dirty]);
  function update<K extends keyof ShopInput>(key: K, value: ShopInput[K]) { setDirty(true); setDraft((current) => ({ ...current, [key]: value })); }
  function selectShop(shop: Shop) { if (dirty && !window.confirm("You have unsaved changes. Leave this shop?")) return; setSelectedId(shop.id); setIsNew(false); setDirty(false); setError(null); setDraft(shopDraft(shop)); }
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setError(null); try { const input = shopInputSchema.parse(draft); if (isNew) { const created = await jsonRequest<Shop>("/api/shops", "POST", input); setSelectedId(created.id); notify(`Created ${created.name}`); } else if (selectedId) { await jsonRequest("/api/shops", "PATCH", { id: selectedId, ...input }); notify("Shop settings saved"); } setDirty(false); await onChange(); setIsNew(false); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); } }
  async function archive() { if (!selected) return; setBusy(true); setError(null); try { await jsonRequest("/api/shops", "PATCH", { id: selected.id, active: !selected.active }); notify(selected.active ? "Shop archived" : "Shop unarchived"); setConfirmOpen(false); setDirty(false); await onChange(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); } }
  async function remove() { if (!selected) return; setBusy(true); setError(null); try { await deleteRequest(`/api/shops/${selected.id}`); notify("Shop deleted"); setConfirmOpen(false); setSelectedId(null); setDirty(false); await onChange(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); } }
  function startNew() { if (dirty && !window.confirm("You have unsaved changes. Start a new shop?")) return; setDraft(blankShop()); setSelectedId(null); setIsNew(true); setDirty(false); setError(null); }
  return <div className="space-y-6">
    <div className="flex items-center gap-3 overflow-x-auto border-b border-rule pb-3" aria-label="Shops"><div className="flex min-w-max gap-2">{shops.map((shop) => <button key={shop.id} className={`min-h-11 border border-rule px-3 text-left text-sm ${selectedId === shop.id && !isNew ? "bg-fg text-bg" : shop.active ? "text-fg hover:bg-surface" : "text-muted hover:bg-surface"}`} type="button" onClick={() => selectShop(shop)}><span className="block font-semibold">{shop.name}</span>{!shop.active ? <span className="text-xs">Archived</span> : null}</button>)}<Button variant="secondary" size="sm" type="button" onClick={startNew}>Add shop</Button></div></div>
    <form className="space-y-7 pb-24" onSubmit={(event) => void submit(event)}><div className="grid gap-8 md:grid-cols-2"><div className="space-y-7"><Group title="Details" open><Input label="Shop name" required value={draft.name} onChange={(event) => update("name", event.target.value)} /><Input label="Legal name" value={draft.legal_name ?? ""} onChange={(event) => update("legal_name", event.target.value || null)} /><Input label="Phone" inputMode="tel" value={draft.phone ?? ""} onChange={(event) => update("phone", event.target.value || null)} /><Input label="Email" type="email" value={draft.email ?? ""} onChange={(event) => update("email", event.target.value || null)} /><Textarea label="Address" value={draft.address ?? ""} onChange={(event) => update("address", event.target.value || null)} /><div className="grid gap-4 sm:grid-cols-2"><Input label="City" value={draft.city ?? ""} onChange={(event) => update("city", event.target.value || null)} /><Input label="State" value={draft.state ?? ""} onChange={(event) => update("state", event.target.value || null)} /><Input label="State code" inputMode="numeric" value={draft.state_code ?? ""} onChange={(event) => update("state_code", event.target.value || null)} /><Input label="Pincode" inputMode="numeric" value={draft.pincode ?? ""} onChange={(event) => update("pincode", event.target.value || null)} /></div></Group><Group title="GST"><Input label="GSTIN" helper="Leave empty to issue bills without GST" value={draft.gstin ?? ""} onChange={(event) => update("gstin", event.target.value || null)} /><label className="flex min-h-12 items-center gap-3 border border-rule px-3 text-sm"><input type="checkbox" checked={draft.tax_inclusive} onChange={(event) => update("tax_inclusive", event.target.checked)} />Prices include GST</label></Group><Group title="UPI"><Input label="UPI ID" value={draft.upi_vpa ?? ""} onChange={(event) => update("upi_vpa", event.target.value || null)} /><Input label="Payee name" value={draft.upi_payee_name ?? ""} onChange={(event) => update("upi_payee_name", event.target.value || null)} /></Group></div><div className="space-y-7"><Group title="Invoice" open><div className="grid gap-4 sm:grid-cols-2"><Input label="Prefix" required value={draft.invoice_prefix} onChange={(event) => update("invoice_prefix", event.target.value)} /><Input label="Number format" required value={draft.invoice_format} onChange={(event) => update("invoice_format", event.target.value)} /><Select label="Paper size" value={draft.paper_size} onChange={(event) => update("paper_size", event.target.value as ShopInput["paper_size"])}><option value="A4">A4</option><option value="THERMAL80">80mm thermal</option></Select><Field label="Accent"><input className="h-12 w-full border border-rule bg-surface" type="color" value={draft.invoice_accent ?? "#0f766e"} onChange={(event) => update("invoice_accent", event.target.value)} /></Field></div><Textarea label="Header" value={draft.invoice_header ?? ""} onChange={(event) => update("invoice_header", event.target.value || null)} /><Textarea label="Footer" value={draft.invoice_footer ?? ""} onChange={(event) => update("invoice_footer", event.target.value || null)} /><Textarea label="Terms" value={draft.invoice_terms ?? ""} onChange={(event) => update("invoice_terms", event.target.value || null)} /><LogoPicker value={draft.logo_data_url} onChange={(value) => { setDirty(true); update("logo_data_url", value); }} /></Group></div></div>{error ? <p className="border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert">{error}</p> : null}<div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-bg py-4"><div>{selected && !isNew ? <Button variant="danger-link" size="inline" type="button" onClick={() => setConfirmOpen(true)}>{selected.active ? "Archive shop" : "Delete shop"}</Button> : null}{selected && !isNew && !selected.active ? <Button className="ml-4" variant="link" size="inline" type="button" onClick={() => setConfirmOpen(true)}>Unarchive</Button> : null}</div><Button variant="primary" type="submit" disabled={busy} loading={busy}>Save shop</Button></div></form>
    {selected ? <ShopDeleteSheet shop={selected} open={confirmOpen} busy={busy} onClose={() => setConfirmOpen(false)} onDelete={remove} onArchive={archive} /> : null}
  </div>;
}

function PlaceholderSection({ title }: { title: string }) { return <div className="max-w-[560px] border-y border-rule py-6 text-sm text-muted">{title} settings</div>; }

export function SettingsWorkspacePage() {
  const navigate = useNavigate(); const location = useLocation(); const { refreshShops } = useAuth(); const [shops, setShops] = useState<Shop[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null);
  const section = sections.find((item) => item.path === location.pathname)?.id ?? "home";
  async function loadShops() { setLoading(true); setError(null); try { const response = await fetch("/api/shops", { headers: { Accept: "application/json" }, credentials: "same-origin" }); if (!response.ok) throw new Error("Unable to load shops"); const payload = await response.json() as { shops: Shop[] }; setShops(payload.shops); await refreshShops(); } catch (caught) { setError(errorText(caught)); } finally { setLoading(false); } }
  useEffect(() => { void loadShops(); }, []);
  useEffect(() => { if (location.pathname === "/settings" && window.matchMedia("(min-width: 768px)").matches) navigate("/settings/shops", { replace: true }); }, [location.pathname, navigate]);
  function notify(message: string) { setNotice(message); window.setTimeout(() => setNotice(null), 2600); }
  if (loading) return <Page width="list" className="py-10"><p className="text-sm text-muted">Loading settings…</p></Page>;
  if (error) return <Page width="form" className="py-10"><section className="border border-danger/30 bg-danger/10 p-5"><h1 className="font-semibold">Settings unavailable</h1><p className="mt-2 text-sm text-danger">{error}</p><Button className="mt-5" variant="primary" type="button" onClick={() => void loadShops()}>Try again</Button></section></Page>;
  const title = sections.find((item) => item.id === section)?.label;
  return <Page width="list" className="py-8 sm:py-10"><h1 className="font-display text-3xl font-bold">Settings</h1>{section === "home" ? <div className="mt-8 divide-y divide-rule border-y border-rule md:hidden">{sections.map((item) => <button className="flex min-h-14 w-full items-center justify-between py-4 text-left" key={item.id} type="button" onClick={() => navigate(item.path)}><span className="font-medium">{item.label}</span><ChevronRight className="size-4 text-muted" /></button>)}</div> : <><div className="mt-6 hidden overflow-x-auto border-b border-rule md:block"><nav className="flex min-w-max gap-6" aria-label="Settings sections">{sections.map((item) => <button className={`min-h-12 border-b-2 px-1 text-sm font-semibold ${section === item.id ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg"}`} key={item.id} type="button" onClick={() => navigate(item.path)}>{item.label}</button>)}</nav></div><div className="mt-6 flex items-center gap-2 md:hidden"><Button variant="ghost" size="icon" type="button" aria-label="Back to settings" onClick={() => navigate("/settings")}><ArrowLeft className="size-5" /></Button><h2 className="font-display text-2xl font-bold">{title}</h2></div><h2 className="mt-8 hidden font-display text-2xl font-bold md:block">{title}</h2><section className="mt-8">{section === "shops" ? <ShopsSection shops={shops} onChange={loadShops} notify={notify} /> : <PlaceholderSection title={title ?? "Settings"} />}</section></>}{notice ? <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 border border-rule bg-fg px-4 py-3 text-sm text-bg" role="status">{notice}</div> : null}</Page>;
}
