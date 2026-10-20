import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { z } from "zod";
import { ArrowLeft, ChevronDown, ChevronUp, Check, ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { auditResponseSchema, brandLogoNameSchema, brandLogoSchema, categoryListResponseSchema, lensNameListResponseSchema, removalResponseSchema, shopInputSchema, shopPatchSchema, shopSchema, themeSchema, themeUpdateSchema, type AdminUser, type AuditEntry, type BrandLogo, type Category, type LensName, type Shop, type ShopInput, type ThemeUpdate } from "../../../shared/schemas";
import { accentForSurface, bestContrastText } from "../../../shared/theme";
import { apiErrorMessage, apiRequest, deleteRequest, jsonRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { useTheme } from "../theme/ThemeProvider";
import { Badge, BottomSheet, Button, ColorInput, Field, FileInput, Input, Page, Select, Textarea, useToast } from "../components/ui";
import { useSchemaForm } from "../hooks/useSchemaForm";
import { auditQuerySchema, catalogNameSchema, createUserResetPasswordSchema, imageDataUrlSchema } from "../../../shared/schemas";
import { createUserFormSchema, userEditFormSchema } from "../lib/form-schemas";
import { diffFormValues } from "../lib/form-validation";
import { cacheBrandLogos, loadBrandLogos, resizeBrandLogo } from "../lib/brand-logos";
import { resizeShopLogo } from "../lib/shop-logo-image";

type SettingsSection = "home" | "shops" | "users" | "categories" | "branding" | "data";
const sections: Array<{ id: Exclude<SettingsSection, "home">; label: string; path: string }> = [
  { id: "shops", label: "Shops", path: "/settings/shops" },
  { id: "users", label: "Users", path: "/settings/users" },
  { id: "categories", label: "Categories & lenses", path: "/settings/categories" },
  { id: "branding", label: "Branding", path: "/settings/branding" },
  { id: "data", label: "Data & audit", path: "/settings/data-audit" }
];

function errorText(error: unknown): string { return apiErrorMessage(error); }

function blankShop(): ShopInput {
  return { name: "", legal_name: null, address: null, city: null, state: null, state_code: null, pincode: null, phone: null, phone2: null, email: null, gstin: null, tax_inclusive: true, upi_vpa: null, upi_payee_name: null, invoice_prefix: "SHOP", invoice_format: "{PREFIX}/{FY}/{SEQ4}", logo_data_url: null, invoice_accent: null, invoice_header: null, invoice_footer: null, invoice_terms: null, paper_format: "5X7", active: true };
}

function shopDraft(shop: Shop | null): ShopInput {
  if (!shop) return blankShop();
  return { name: shop.name, legal_name: shop.legal_name, address: shop.address, city: shop.city, state: shop.state, state_code: shop.state_code, pincode: shop.pincode, phone: shop.phone, phone2: shop.phone2 ?? null, email: shop.email, gstin: shop.gstin, tax_inclusive: shop.tax_inclusive, upi_vpa: shop.upi_vpa, upi_payee_name: shop.upi_payee_name, invoice_prefix: shop.invoice_prefix, invoice_format: shop.invoice_format, logo_data_url: shop.logo_data_url, invoice_accent: shop.invoice_accent, invoice_header: shop.invoice_header, invoice_footer: shop.invoice_footer, invoice_terms: shop.invoice_terms, paper_format: shop.paper_format, active: shop.active };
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
    for (const quality of [0.85, 0.72, 0.58, 0.45, 0.32]) { const parsed = imageDataUrlSchema.safeParse(canvas.toDataURL("image/jpeg", quality)); if (parsed.success) return parsed.data; }
    throw new Error("Please choose a smaller logo image");
  } finally { URL.revokeObjectURL(source); }
}

function LogoPicker({ value, onChange, onBusyChange, kind = "shop" }: { value: string | null | undefined; onChange: (value: string | null) => void; onBusyChange: (busy: boolean) => void; kind?: "shop" | "theme" }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function select(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
    setBusy(true); onBusyChange(true); setError(null);
    try { onChange(await (kind === "shop" ? resizeShopLogo(file) : resizeLogo(file))); }
    catch (caught) { const message = caught instanceof Error ? caught.message : "Unable to read this image"; setError(message); if (kind === "shop") toast.show(message); }
    finally { setBusy(false); onBusyChange(false); }
  }
  return <div className="flex flex-wrap items-center gap-4"><div className="flex h-16 w-16 items-center justify-center overflow-hidden border border-rule bg-bg">{value ? <img className="max-h-full max-w-full object-contain" src={value} alt="Selected logo" /> : <span className="text-xs text-muted">No logo</span>}</div><div><FileInput accept="image/png,image/jpeg,image/webp" onChange={(event) => void select(event)} disabled={busy}>{busy ? "Resizing…" : "Choose logo"}</FileInput>{value ? <Button className="ml-2" size="inline" variant="link" type="button" disabled={busy} onClick={() => { setError(null); onChange(null); }}>Remove</Button> : null}{error ? <p className="mt-2 text-xs text-danger" role="alert">{error}</p> : null}</div></div>;
}

function Group({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  const [desktop, setDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches);
  const [expanded, setExpanded] = useState(open);
  useEffect(() => { const media = window.matchMedia("(min-width: 768px)"); const update = () => { setDesktop(media.matches); if (!media.matches) setExpanded(open); }; update(); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, [open]);
  return <details className="settings-group border-b border-rule pb-5 open:pb-6 md:block md:border-0 md:pb-0" open={desktop || expanded} onToggle={(event) => { if (!desktop) setExpanded(event.currentTarget.open); }}><summary className="cursor-pointer list-none py-4 text-xs font-semibold text-muted marker:hidden md:hidden">{title}<ChevronRight className="float-right mt-0.5 size-4" /></summary><div className="space-y-4 pt-2 md:block md:pt-4">{children}</div></details>;
}

function DiscardChangesDialog({ onDiscard, onKeepEditing }: { onDiscard: () => void; onKeepEditing: () => void }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="presentation"><section className="w-full max-w-md border border-rule bg-surface p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="discard-changes-title"><h2 id="discard-changes-title" className="font-display text-xl font-bold">Discard changes?</h2><p className="mt-3 text-sm text-muted">Your unsaved settings will be lost.</p><div className="mt-6 flex justify-end gap-3"><Button variant="secondary" type="button" onClick={onKeepEditing}>Keep editing</Button><Button variant="danger-solid" type="button" onClick={onDiscard}>Discard</Button></div></section></div>;
}

function ShopDeleteSheet({ shop, open, busy, onClose, onDelete, onArchive }: { shop: Shop; open: boolean; busy: boolean; onClose: () => void; onDelete: () => Promise<void>; onArchive: () => Promise<void> }) {
  const [confirmation, setConfirmation] = useState("");
  const validation = useSchemaForm(z.object({ confirmation: shopSchema.shape.name }).refine((value) => value.confirmation === shop.name.trim(), { path: ["confirmation"], message: "Type the shop name exactly to confirm" }), { confirmation });
  useEffect(() => { if (!open) { setConfirmation(""); validation.reset(); } }, [open]);
  return <BottomSheet open={open} title={shop.active ? "Archive or delete shop" : "Unarchive or delete shop"} onClose={onClose}>
    <form {...validation.formProps} className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (busy || !validation.validate()) return; const submitter = (event.nativeEvent as SubmitEvent).submitter; if (submitter instanceof HTMLButtonElement && submitter.value === "delete") void onDelete(); else void onArchive(); }}><p className="text-sm text-muted">Type <span className="font-semibold text-fg">{shop.name}</span> to confirm a shop change.</p><Input {...validation.field("confirmation")} label="Shop name" maxLength={Math.max(60, shop.name.length)} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoFocus />
      <div className="flex flex-wrap gap-3"><Button variant="secondary" type="submit" value="archive" loading={busy}>{shop.active ? "Archive shop" : "Unarchive shop"}</Button><Button variant="danger-solid" type="submit" value="delete" disabled={busy}>Delete shop</Button></div>
    </form>
  </BottomSheet>;
}

function ShopsSection({ shops, onChange, notify, onDirtyChange }: { shops: Shop[]; onChange: () => Promise<void>; notify: (message: string) => void; onDirtyChange: (dirty: boolean) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(shops[0]?.id ?? null); const [draft, setDraft] = useState<ShopInput>(() => shopDraft(shops[0] ?? null)); const [isNew, setIsNew] = useState(shops.length === 0); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [dirty, setDirty] = useState(false); const [confirmOpen, setConfirmOpen] = useState(false); const [discardAction, setDiscardAction] = useState<(() => void) | null>(null);
  const selected = selectedId ? shops.find((shop) => shop.id === selectedId) ?? null : null;
  const [baseline, setBaseline] = useState<ShopInput>(() => shopDraft(shops[0] ?? null));
  const changes = diffFormValues(baseline, draft);
  const validation = useSchemaForm(isNew ? shopInputSchema : shopPatchSchema, isNew ? draft : { id: selectedId, ...changes });
  const [logoBusy, setLogoBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLogoBusy(false);
    if (!dirty) { const next = shopDraft(selected); setDraft(next); setBaseline(next); }
    if (!dirty && selected?.logo_asset_id && !selected.logo_data_url) {
      setLogoBusy(true);
      void apiRequest<unknown>(`/api/shops/${selected.id}`).then((value) => {
        const detail = shopSchema.parse(value);
        if (!cancelled) {
          setDraft((current) => ({ ...current, logo_data_url: detail.logo_data_url }));
          setBaseline((current) => ({ ...current, logo_data_url: detail.logo_data_url }));
        }
      }).catch((caught) => { if (!cancelled) setError(errorText(caught)); })
        .finally(() => { if (!cancelled) setLogoBusy(false); });
    }
    return () => { cancelled = true; };
  }, [selectedId, shops]);
  useEffect(() => { const handler = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } }; window.addEventListener("beforeunload", handler); return () => window.removeEventListener("beforeunload", handler); }, [dirty]);
  function setDirtyState(value: boolean) { setDirty(value); onDirtyChange(value); }
  function requestChange(action: () => void) { if (busy || logoBusy) return; if (dirty) setDiscardAction(() => action); else action(); }
  function discardChanges() { const action = discardAction; setDiscardAction(null); setDirtyState(false); action?.(); }
  function update<K extends keyof ShopInput>(key: K, value: ShopInput[K]) { setDirtyState(true); setDraft((current) => ({ ...current, [key]: value })); }
  function selectShop(shop: Shop) { if (selectedId === shop.id && !isNew) return; requestChange(() => { validation.reset(); setSelectedId(shop.id); setIsNew(false); setError(null); const next = shopDraft(shop); setDraft(next); setBaseline(next); }); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || logoBusy) return;
    const input = validation.validate(); if (!input) return;
    if (!isNew && Object.keys(changes).length === 0) { setDirtyState(false); notify("No changes to save"); return; }
    setBusy(true); setError(null);
    try {
      if (isNew) { const created = await jsonRequest<Shop>("/api/shops", "POST", input); setSelectedId(created.id); notify(`Created ${created.name}`); }
      else if (selectedId) { await jsonRequest("/api/shops", "PATCH", input); notify("Shop settings saved"); }
      setDirtyState(false); await onChange(); setIsNew(false);
    } catch (caught) { validation.acceptServerError(caught); setError(errorText(caught)); } finally { setBusy(false); }
  }
  async function archive() { if (!selected) return; setBusy(true); setError(null); try { await jsonRequest("/api/shops", "PATCH", { id: selected.id, active: !selected.active }); notify(selected.active ? "Shop archived" : "Shop unarchived"); setConfirmOpen(false); setDirtyState(false); await onChange(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); } }
  async function remove() { if (!selected) return; setBusy(true); setError(null); try { await deleteRequest(`/api/shops/${selected.id}`); notify("Shop deleted"); setConfirmOpen(false); setSelectedId(null); setDirtyState(false); await onChange(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); } }
  function startNew() { requestChange(() => { validation.reset(); const next = blankShop(); setDraft(next); setBaseline(next); setSelectedId(null); setIsNew(true); setError(null); }); }
  return <div className="space-y-6">
    <div className="flex items-center gap-3 overflow-x-auto border-b border-rule pb-3" aria-label="Shops"><div className="flex min-w-max gap-2">{shops.map((shop) => <button key={shop.id} className={`min-h-11 border border-rule px-3 text-left text-sm ${selectedId === shop.id && !isNew ? "bg-fg text-bg" : shop.active ? "text-fg hover:bg-surface" : "text-muted hover:bg-surface"}`} type="button" onClick={() => selectShop(shop)}><span className="block font-semibold">{shop.name}</span>{!shop.active ? <span className="text-xs">Archived</span> : null}</button>)}<Button variant="secondary" size="sm" type="button" onClick={startNew}>Add shop</Button></div></div>
    <form {...validation.formProps} className="space-y-7 pb-24" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy || logoBusy} className="grid gap-8 md:grid-cols-2"><div className="space-y-7">
        <Group title="Details" open>
          <Input {...validation.field("name")} label="Shop name" required maxLength={60} value={draft.name} onChange={(event) => update("name", event.target.value)} />
          <Input {...validation.field("legal_name")} label="Legal name" maxLength={60} value={draft.legal_name ?? ""} onChange={(event) => update("legal_name", event.target.value || null)} />
           <div className="grid gap-4 sm:grid-cols-2"><Input {...validation.field("phone")} label="Phone" phone inputMode="tel" maxLength={20} value={draft.phone ?? ""} onChange={(event) => update("phone", event.target.value || null)} /><Input {...validation.field("phone2")} label="Second phone (optional)" phone inputMode="tel" maxLength={20} value={draft.phone2 ?? ""} onChange={(event) => update("phone2", event.target.value || null)} /></div>
          <Input {...validation.field("email")} label="Email" type="email" maxLength={120} value={draft.email ?? ""} onChange={(event) => update("email", event.target.value || null)} />
          <Textarea {...validation.field("address")} label="Address" maxLength={250} value={draft.address ?? ""} onChange={(event) => update("address", event.target.value || null)} />
          <div className="grid gap-4 sm:grid-cols-2">{([ ["city", "City"], ["state", "State"], ["state_code", "State code"], ["pincode", "Pincode"] ] as const).map(([key, label]) => <Input key={key} {...validation.field(key)} label={label} inputMode={key === "state_code" || key === "pincode" ? "numeric" : "text"} maxLength={key === "state_code" ? 2 : key === "pincode" ? 6 : 120} value={draft[key] ?? ""} onChange={(event) => update(key, event.target.value || null)} />)}</div>
        </Group>
        <Group title="GST"><Input {...validation.field("gstin")} label="GSTIN" maxLength={15} autoCapitalize="characters" helper="Leave empty to issue bills without GST" value={draft.gstin ?? ""} onChange={(event) => update("gstin", event.target.value.toUpperCase() || null)} /><label className="flex min-h-12 items-center gap-3 border border-rule px-3 text-sm"><input type="checkbox" checked={draft.tax_inclusive} onChange={(event) => update("tax_inclusive", event.target.checked)} />Prices include GST</label></Group>
        <Group title="UPI"><Input {...validation.field("upi_vpa")} label="UPI ID" maxLength={120} value={draft.upi_vpa ?? ""} onChange={(event) => update("upi_vpa", event.target.value || null)} /><Input {...validation.field("upi_payee_name")} label="Payee name" maxLength={60} value={draft.upi_payee_name ?? ""} onChange={(event) => update("upi_payee_name", event.target.value || null)} /></Group>
      </div><div className="space-y-7"><Group title="Invoice" open>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input {...validation.field("invoice_prefix")} label="Prefix" required maxLength={10} autoCapitalize="characters" value={draft.invoice_prefix} onChange={(event) => update("invoice_prefix", event.target.value.toUpperCase())} />
          <Input {...validation.field("invoice_format")} label="Number format" required maxLength={120} value={draft.invoice_format} onChange={(event) => update("invoice_format", event.target.value)} />
          <Select {...validation.field("paper_format")} label="Bill size" value={draft.paper_format} onChange={(event) => update("paper_format", event.target.value as ShopInput["paper_format"])}><option value="5X7">5 x 7 inches (portrait, default)</option><option value="A4">A4</option><option value="THERMAL80">Thermal 80 mm</option></Select>
          <Input {...validation.field("invoice_accent")} label="Accent" type="color" value={draft.invoice_accent ?? "#0f766e"} onChange={(event) => update("invoice_accent", event.target.value)} />
        </div>
         {([ ["invoice_header", "Header"], ["invoice_terms", "Terms"] ] as const).map(([key, label]) => <Textarea key={key} {...validation.field(key)} label={label} maxLength={120} value={draft[key] ?? ""} onChange={(event) => update(key, event.target.value || null)} />)}
        <div data-validation-field="logo_data_url" tabIndex={-1} onBlur={validation.field("logo_data_url").onBlur}><LogoPicker value={draft.logo_data_url} onBusyChange={setLogoBusy} onChange={(value) => update("logo_data_url", value)} />{validation.errors.logo_data_url ? <p className="text-sm text-danger">{validation.errors.logo_data_url}</p> : null}</div>
      </Group></div></fieldset>
      {error ? <p className="border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert">{error}</p> : null}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-bg py-4"><div>{selected && !isNew ? <Button variant="danger-link" size="inline" type="button" disabled={busy || logoBusy} onClick={() => setConfirmOpen(true)}>{selected.active ? "Archive shop" : "Delete shop"}</Button> : null}{selected && !isNew && !selected.active ? <Button className="ml-4" variant="link" size="inline" type="button" disabled={busy || logoBusy} onClick={() => setConfirmOpen(true)}>Unarchive</Button> : null}</div><Button variant="primary" type="submit" disabled={logoBusy} loading={busy}>Save shop</Button></div>
    </form>
     {selected ? <ShopDeleteSheet shop={selected} open={confirmOpen} busy={busy} onClose={() => setConfirmOpen(false)} onDelete={remove} onArchive={archive} /> : null}{discardAction ? <DiscardChangesDialog onDiscard={discardChanges} onKeepEditing={() => setDiscardAction(null)} /> : null}
  </div>;
}

function UserSheet({ user, shops, open, onClose, onSaved }: { user: AdminUser | null; shops: Shop[]; open: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(""); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState(""); const [resetting, setResetting] = useState(false); const [role, setRole] = useState<"admin" | "shopkeeper">("shopkeeper"); const [shopIds, setShopIds] = useState<string[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const createFormSchema = createUserFormSchema(role);
  const resetFormSchema = createUserResetPasswordSchema(user?.role ?? "shopkeeper");
  const changes = user ? diffFormValues(
    { name: user.name, role: user.role, shop_ids: user.role === "shopkeeper" ? [...user.shop_ids].sort() : [] },
    { name, role, shop_ids: role === "shopkeeper" ? [...shopIds].sort() : [] }
  ) : {};
  const validation = useSchemaForm(user ? userEditFormSchema : createFormSchema, user ? { id: user.id, ...changes } : { name, username, password, confirm_password: confirmPassword, role, shop_ids: role === "shopkeeper" ? shopIds : [] });
  const resetValidation = useSchemaForm(resetFormSchema, { password, confirm_password: confirmPassword });
  useEffect(() => { setName(user?.name ?? ""); setUsername(user?.username ?? ""); setPassword(""); setConfirmPassword(""); setResetting(false); setRole(user?.role ?? "shopkeeper"); setShopIds(user?.shop_ids ?? []); setError(null); validation.reset(); resetValidation.reset(); }, [user, open]);
  function toggleShop(id: string) { setShopIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const input = validation.validate(); if (!input) return;
    setBusy(true); setError(null);
    try {
      if (user) {
        const { shop_ids, ...patch } = input as z.output<typeof userEditFormSchema>;
        if (Object.keys(patch).length > 1) await jsonRequest("/api/users", "PATCH", patch);
        if (shop_ids !== undefined) await jsonRequest(`/api/users/${user.id}/shops`, "PUT", { shop_ids });
      }
      else { const { confirm_password: _confirm, ...payload } = input as z.output<typeof createFormSchema>; await jsonRequest("/api/users", "POST", payload); }
      await onSaved(); onClose();
    } catch (caught) { validation.acceptServerError(caught); setError(errorText(caught)); } finally { setBusy(false); }
  }
  async function resetPassword(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!user || busy) return; const input = resetValidation.validate(); if (!input) return; setBusy(true); setError(null); try { await jsonRequest(`/api/users/${user.id}/reset-password`, "POST", input); setResetting(false); setPassword(""); setConfirmPassword(""); } catch (caught) { resetValidation.acceptServerError(caught); setError(errorText(caught)); } finally { setBusy(false); } }
  async function toggleActive() { if (!user) return; setBusy(true); setError(null); try { await jsonRequest("/api/users", "PATCH", { id: user.id, active: !user.active }); await onSaved(); onClose(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); } }
  return <BottomSheet open={open} title={user ? "Edit user" : "Add user"} onClose={onClose}>
    {resetting && user ? <form {...resetValidation.formProps} className="space-y-4" onSubmit={(event) => void resetPassword(event)}>
      <p className="text-sm text-muted">Reset password for {user.name}. {user.role === "admin" ? "At least 10 characters." : "At least 6 characters."}</p>
      <Input {...resetValidation.field("password")} label="New password or PIN" required type="password" maxLength={256} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      <Input {...resetValidation.field("confirm_password")} label="Confirm password" required type="password" maxLength={256} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}<div className="flex gap-3"><Button variant="primary" type="submit" loading={busy}>Save password</Button><Button variant="secondary" type="button" disabled={busy} onClick={() => setResetting(false)}>Back to user</Button></div>
    </form> : <form {...validation.formProps} className="space-y-4" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy} className="space-y-4">
        <Input {...validation.field("name")} label="Name" required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
        <Input {...validation.field("username")} label="Username" required disabled={Boolean(user)} maxLength={32} autoCapitalize="none" value={username} onChange={(event) => setUsername(event.target.value)} />
        {!user ? <><Input {...validation.field("password")} label="Password or PIN" helper={role === "admin" ? "At least 10 characters." : "At least 6 characters."} required type="password" maxLength={256} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /><Input {...validation.field("confirm_password")} label="Confirm password" required type="password" maxLength={256} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></> : null}
        <Select {...validation.field("role")} label="Role" value={role} onChange={(event) => setRole(event.target.value as typeof role)}><option value="shopkeeper">Shopkeeper</option><option value="admin">Admin</option></Select>
        {role === "shopkeeper" ? <div data-validation-field="shop_ids" tabIndex={-1} onBlur={validation.field("shop_ids").onBlur}><p className="mb-2 text-xs font-semibold text-muted">Shops</p><div className="flex flex-wrap gap-2">{shops.filter((shop) => shop.active).map((shop) => <button className={`min-h-11 border px-3 text-sm ${shopIds.includes(shop.id) ? "bg-fg text-bg" : "border-rule text-fg hover:bg-surface"}`} aria-pressed={shopIds.includes(shop.id)} key={shop.id} type="button" onClick={() => toggleShop(shop.id)}>{shop.name}</button>)}</div>{validation.errors.shop_ids || (!user && shopIds.length === 0) ? <p className="mt-2 text-xs text-danger">{validation.errors.shop_ids ?? "Select at least one shop."}</p> : null}</div> : null}
      </fieldset>
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4"><Button variant="primary" type="submit" disabled={!user && role === "shopkeeper" && shopIds.length === 0} loading={busy}>Save user</Button>{user ? <div className="flex gap-3"><Button variant="secondary" type="button" disabled={busy} onClick={() => { setResetting(true); setPassword(""); setConfirmPassword(""); setError(null); resetValidation.reset(); }}>Reset password</Button><Button variant="danger-link" type="button" disabled={busy} onClick={() => void toggleActive()}>{user.active ? "Deactivate" : "Reactivate"}</Button></div> : null}</div>
    </form>}
  </BottomSheet>;
}

function UsersSection({ shops, notify }: { shops: Shop[]; notify: (message: string) => void }) {
  const [users, setUsers] = useState<AdminUser[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [editing, setEditing] = useState<AdminUser | null>(null); const [sheetOpen, setSheetOpen] = useState(false);
  async function load() { setLoading(true); setError(null); try { const response = await apiRequest<{ users: AdminUser[] }>("/api/users"); setUsers(response.users); } catch (caught) { setError(errorText(caught)); } finally { setLoading(false); } }
  useEffect(() => { void load(); }, []);
  return <div className="max-w-[960px] space-y-4"><div className="flex items-center justify-between gap-4"><p className="text-sm text-muted">Manage access without deleting user records.</p><Button variant="primary" type="button" onClick={() => { setEditing(null); setSheetOpen(true); }}>Add user</Button></div>{error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}{loading ? <p className="text-sm text-muted">Loading users…</p> : <div className="overflow-x-auto border-y border-rule"><div className="hidden grid-cols-[1.4fr_1.2fr_1fr_1.5fr_100px] gap-4 border-b border-rule px-3 py-3 text-xs font-semibold text-muted md:grid"><span>Name</span><span>Username</span><span>Role</span><span>Shops</span><span>Status</span></div>{users.map((user) => <button className="grid w-full grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-b border-rule px-3 py-4 text-left last:border-b-0 hover:bg-surface md:grid-cols-[1.4fr_1.2fr_1fr_1.5fr_100px] md:items-center" key={user.id} type="button" onClick={() => { setEditing(user); setSheetOpen(true); }}><span className="font-medium">{user.name}<span className="block text-xs text-muted md:hidden">@{user.username} · {user.role}</span></span><span className="hidden text-sm md:block">@{user.username}</span><span className="hidden text-sm capitalize md:block">{user.role}</span><span className="hidden text-sm text-muted md:block">{user.role === "admin" ? "All shops" : user.shop_ids.map((id) => shops.find((shop) => shop.id === id)?.name).filter(Boolean).join(", ")}</span><span className="justify-self-end"><Badge variant={user.active ? "paid" : "cancelled"}>{user.active ? "Active" : "Inactive"}</Badge></span></button>)}</div>}{<UserSheet user={editing} shops={shops} open={sheetOpen} onClose={() => setSheetOpen(false)} onSaved={async () => { await load(); notify(editing ? "User saved" : "User created"); }} />}</div>;
}

function PlaceholderSection({ title }: { title: string }) { return <div className="max-w-[560px] border-y border-rule py-6 text-sm text-muted">{title} settings</div>; }

type CatalogListItem = Category | LensName;

const categoryKinds: Array<{ value: Category["kind"]; label: string }> = [
  { value: "frame", label: "Frame" },
  { value: "lens", label: "Lens" },
  { value: "contact_lens", label: "Contact lens" },
  { value: "sunglasses", label: "Sunglasses" },
  { value: "accessory", label: "Accessory" },
  { value: "service", label: "Service" },
  { value: "other", label: "Other" }
];

function CatalogRemoveSheet({ item, kind, open, busy, onClose, onRemove }: { item: CatalogListItem | null; kind: "category" | "lens"; open: boolean; busy: boolean; onClose: () => void; onRemove: () => Promise<void> }) {
  const label = kind === "category" ? "category" : "lens name";
  return <BottomSheet open={open} title={`Remove ${label}`} onClose={onClose}>
    <div className="space-y-4"><p className="text-sm text-muted">Remove <span className="font-semibold text-fg">{item?.name}</span>? If it appears on a past bill, it will be hidden instead so the bill keeps its name.</p><div className="flex flex-wrap gap-3"><Button variant="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="danger-solid" type="button" loading={busy} onClick={() => void onRemove()}>Remove</Button></div></div>
  </BottomSheet>;
}

function BrandLogoRemoveSheet({ logo, open, busy, onClose, onRemove }: { logo: BrandLogo | null; open: boolean; busy: boolean; onClose: () => void; onRemove: () => Promise<void> }) {
  return <BottomSheet open={open} title="Remove brand logo" onClose={onClose}>
    <div className="space-y-4"><p className="text-sm text-muted">Remove <span className="font-semibold text-fg">{logo?.name}</span>? If it appears on a past bill, it will be hidden instead so that bill keeps its logo.</p><div className="flex flex-wrap gap-3"><Button variant="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</Button><Button variant="danger-solid" type="button" loading={busy} onClick={() => void onRemove()}>Remove</Button></div></div>
  </BottomSheet>;
}

function CatalogList({ title, kind, items, onReload }: { title: string; kind: "category" | "lens"; items: CatalogListItem[]; onReload: () => Promise<void> }) {
  const { user } = useAuth();
  const toast = useToast();
  const canManageVisibility = user?.role === "admin";
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<Category["kind"]>("other");
  const [newRequiresRx, setNewRequiresRx] = useState(false);
  const [newError, setNewError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [rowState, setRowState] = useState<Record<string, { saved?: boolean; added?: boolean; error?: string }>>({});
  const [removeItem, setRemoveItem] = useState<CatalogListItem | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const skipBlur = useRef(false);
  const newInputRef = useRef<HTMLInputElement>(null);
  const ordered = [...items].sort((left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name));
  const visible = ordered.filter((item) => item.active);
  const hidden = ordered.filter((item) => !item.active);
  const path = kind === "category" ? "/api/categories" : "/api/lens-names";
  const errorFor = (caught: unknown) => errorText(caught);
  function markSaved(id: string) { setRowState((current) => ({ ...current, [id]: { saved: true } })); window.setTimeout(() => setRowState((current) => ({ ...current, [id]: {} })), 1800); }
  function markAdded(id: string) { setRowState((current) => ({ ...current, [id]: { added: true } })); window.setTimeout(() => setRowState((current) => ({ ...current, [id]: {} })), 1800); }
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (savingId !== null) return; const result = catalogNameSchema.safeParse(newName.trim());
    if (!result.success) { setNewError(result.error.issues[0]?.message ?? "Enter a valid name"); return; }
    setSavingId("new"); setNewError(null);
    try {
      const created = await jsonRequest<{ id?: string }>(path, "POST", kind === "category"
        ? { name: result.data, kind: newKind, requires_rx: newRequiresRx, sort_order: ordered.length, active: true }
        : { name: result.data });
      setNewName("");
      if (kind === "category") { setNewKind("other"); setNewRequiresRx(false); }
      await onReload();
      if (created.id) markAdded(created.id);
      window.requestAnimationFrame(() => newInputRef.current?.focus());
    }
    catch (caught) { setNewError(errorFor(caught)); } finally { setSavingId(null); }
  }
  function beginRename(item: CatalogListItem) { setEditingId(item.id); setEditingName(item.name); setRowState((current) => ({ ...current, [item.id]: {} })); }
  function cancelRename() { setEditingId(null); setEditingName(""); }
  async function saveRename(item: CatalogListItem) {
    if (savingId === item.id) return; const result = catalogNameSchema.safeParse(editingName);
    if (!result.success) { setRowState((current) => ({ ...current, [item.id]: { error: result.error.issues[0]?.message ?? "Enter a valid name" } })); return; }
    if (result.data === item.name) { cancelRename(); return; }
    setSavingId(item.id); setRowState((current) => ({ ...current, [item.id]: {} }));
    try { await jsonRequest(path, "PATCH", { id: item.id, name: result.data }); cancelRename(); await onReload(); markSaved(item.id); }
    catch (caught) { setEditingName(item.name); setRowState((current) => ({ ...current, [item.id]: { error: errorFor(caught) } })); } finally { setSavingId(null); }
  }
  async function toggleVisibility(item: CatalogListItem) {
    if (!canManageVisibility || savingId === item.id) return; setSavingId(item.id); setRowState((current) => ({ ...current, [item.id]: {} }));
    try { await jsonRequest(path, "PATCH", { id: item.id, active: !item.active }); await onReload(); markSaved(item.id); }
    catch (caught) { setRowState((current) => ({ ...current, [item.id]: { error: errorFor(caught) } })); } finally { setSavingId(null); }
  }
  async function removeItemConfirmed() {
    if (!removeItem || removeBusy) return;
    setRemoveBusy(true);
    try {
      const response = removalResponseSchema.parse(await deleteRequest<unknown>(`${path}/${encodeURIComponent(removeItem.id)}`));
      await onReload();
      setRemoveItem(null);
      toast.show(response.message ?? `${kind === "category" ? "Category" : "Lens name"} removed.`);
    } catch (caught) {
      toast.showError(caught);
    } finally {
      setRemoveBusy(false);
    }
  }
  async function move(item: CatalogListItem, direction: -1 | 1) {
    if (!canManageVisibility || savingId === item.id) return; const group = item.active ? visible : hidden; const index = group.findIndex((candidate) => candidate.id === item.id); const target = group[index + direction]; if (!target) return;
    const nextGroup = [...group]; [nextGroup[index], nextGroup[index + direction]] = [nextGroup[index + direction], nextGroup[index]]; const nextOrder = item.active ? [...nextGroup, ...hidden] : [...visible, ...nextGroup];
    setSavingId(item.id); setRowState((current) => ({ ...current, [item.id]: {} }));
    try { await Promise.all(nextOrder.map((candidate, sort_order) => candidate.sort_order === sort_order ? Promise.resolve() : jsonRequest(path, "PATCH", { id: candidate.id, sort_order }))); await onReload(); markSaved(item.id); }
    catch (caught) { setRowState((current) => ({ ...current, [item.id]: { error: errorFor(caught) } })); await onReload(); } finally { setSavingId(null); }
  }
  function row(item: CatalogListItem, index: number, group: CatalogListItem[]): ReactNode {
    const status = rowState[item.id];
    return <div data-catalog-row={item.id} className={`border-b border-rule last:border-b-0 ${status?.added ? "animate-[catalog-row-flash_1.8s_ease-out]" : ""}`} key={item.id}><div className="flex min-h-12 flex-wrap items-center gap-2 py-2">
      <div className="flex min-w-0 flex-1 basis-40 items-center gap-2">
      {editingId === item.id ? <Input className="h-11 flex-1" autoFocus value={editingName} onChange={(event) => setEditingName(event.target.value)} onBlur={() => { if (skipBlur.current) { skipBlur.current = false; return; } void saveRename(item); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveRename(item); } if (event.key === "Escape") { skipBlur.current = true; cancelRename(); } }} maxLength={40} /> : <button className="min-w-0 flex-1 truncate py-2 text-left font-medium hover:underline" type="button" onClick={() => beginRename(item)}>{item.name}</button>}
        <Badge variant={item.active ? "paid" : "cancelled"}>{item.active ? "Active" : "Hidden"}</Badge>
      </div><div className="flex shrink-0 items-center gap-1">
        {status?.added ? <span className="inline-flex items-center gap-1 text-xs text-muted" role="status"><Check className="size-3" />Added</span> : status?.saved ? <span className="inline-flex items-center gap-1 text-xs text-muted"><Check className="size-3" />Saved</span> : null}
       {canManageVisibility ? <button className="grid size-10 shrink-0 place-items-center text-muted hover:bg-surface hover:text-fg" type="button" aria-label={item.active ? `Hide ${item.name}` : `Show ${item.name}`} aria-pressed={item.active} disabled={savingId === item.id} onClick={() => void toggleVisibility(item)}>{item.active ? <Eye className="size-4" /> : <EyeOff className="size-4" />}</button> : null}
       {canManageVisibility ? <Button variant="danger-link" size="inline" type="button" disabled={savingId === item.id || removeBusy} onClick={() => setRemoveItem(item)}>Remove</Button> : null}
      {canManageVisibility ? <><button className="grid size-10 shrink-0 place-items-center text-muted hover:bg-surface hover:text-fg" type="button" aria-label={`Move ${item.name} up`} disabled={index === 0 || savingId !== null} onClick={() => void move(item, -1)}><ChevronUp className="size-4" /></button><button className="grid size-10 shrink-0 place-items-center text-muted hover:bg-surface hover:text-fg" type="button" aria-label={`Move ${item.name} down`} disabled={index === group.length - 1 || savingId !== null} onClick={() => void move(item, 1)}><ChevronDown className="size-4" /></button></> : null}
    </div></div>{status?.error ? <p className="pb-2 text-xs text-danger" role="alert">{status.error}</p> : null}</div>;
  }
   return <><section className="min-w-0"><header className="flex items-baseline justify-between gap-3 border-b border-rule pb-3"><h3 className="font-display text-xl font-bold">{title}</h3><span className="text-sm text-muted">{items.length}</span></header>
      <form className="border-b border-rule py-4" aria-label={kind === "category" ? "Add category" : "Add lens name"} onSubmit={(event) => void add(event)}><div className={kind === "category" ? "grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,12rem)_auto] sm:items-end" : "grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"}><label className="block text-sm font-medium text-fg"><span className="text-[13px] font-medium text-muted">{kind === "category" ? "Category name" : "Lens name"}</span><input ref={newInputRef} className="mt-2 h-12 w-full rounded-token border border-rule bg-surface px-3 text-base text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2" placeholder={kind === "category" ? "For example Frame" : "For example Clear"} maxLength={40} value={newName} onChange={(event) => { setNewName(event.target.value); setNewError(null); }} /></label>{kind === "category" ? <Select label="Type" value={newKind} onChange={(event) => setNewKind(event.target.value as Category["kind"])}>{categoryKinds.map((categoryKind) => <option key={categoryKind.value} value={categoryKind.value}>{categoryKind.label}</option>)}</Select> : null}<Button className="h-12 min-w-[88px]" type="submit" disabled={savingId === "new" || !catalogNameSchema.safeParse(newName.trim()).success} loading={savingId === "new"}><Plus className="size-4 shrink-0" />Add</Button></div>{kind === "category" ? <label className="mt-3 flex min-h-11 items-center gap-3 text-sm text-fg"><input className="size-4" type="checkbox" checked={newRequiresRx} onChange={(event) => setNewRequiresRx(event.target.checked)} />Requires prescription</label> : null}{newError ? <p className="mt-2 text-xs text-danger" role="alert">{newError}</p> : null}</form>
     <div>{visible.map((item, index) => row(item, index, visible))}</div>
       {hidden.length ? <div className="border-t border-rule"><button className="flex min-h-12 w-full items-center justify-between text-left text-sm font-medium text-muted" type="button" aria-expanded={hiddenOpen} onClick={() => setHiddenOpen((current) => !current)}><span>Hidden ({hidden.length})</span>{hiddenOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</button>{hiddenOpen ? hidden.map((item, index) => row(item, index, hidden)) : null}</div> : null}</section><CatalogRemoveSheet item={removeItem} kind={kind} open={removeItem !== null} busy={removeBusy} onClose={() => { if (!removeBusy) setRemoveItem(null); }} onRemove={removeItemConfirmed} /></>;
}

function CategoriesSection() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [lensNames, setLensNames] = useState<LensName[]>([]);
  const [error, setError] = useState<string | null>(null);
  async function load() {
    try {
      const [categoryPayload, lensPayload] = await Promise.all([apiRequest<unknown>("/api/categories?include_inactive=1"), apiRequest<unknown>("/api/lens-names?include_inactive=1")]);
      const nextCategories = categoryListResponseSchema.parse(categoryPayload).categories;
      const nextLenses = lensNameListResponseSchema.parse(lensPayload).lens_names;
      setCategories(nextCategories); setLensNames(nextLenses); setError(null);
    } catch (caught) { setError(errorText(caught)); throw caught; }
  }
  useEffect(() => { void load().catch(() => undefined); }, []);
  return <>{error ? <p className="mb-5 text-sm text-danger" role="alert">{error}</p> : null}<div className="grid gap-10"><CatalogList title="Categories" kind="category" items={categories} onReload={load} /><CatalogList title="Lens names" kind="lens" items={lensNames} onReload={load} /></div></>;
}

function BrandLogosSection() {
  const { user } = useAuth();
  const userId = user?.id;
  const [logos, setLogos] = useState<BrandLogo[]>([]);
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  const [rowState, setRowState] = useState<Record<string, { saved?: boolean; error?: string }>>({});
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newPreview, setNewPreview] = useState<string | null>(null);
  const [newFileBusy, setNewFileBusy] = useState(false);
  const [newBusy, setNewBusy] = useState(false);
  const [newError, setNewError] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState<BrandLogo | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const toast = useToast();

  const ordered = [...logos].sort((left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));

  function replaceLogos(next: BrandLogo[], syncNames = true): void {
    setLogos(next);
    if (userId) cacheBrandLogos(userId, next);
    if (syncNames) setNameDrafts(Object.fromEntries(next.map((logo) => [logo.id, logo.name])));
  }

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void loadBrandLogos(userId, (next) => {
      if (cancelled) return;
      setLogos(next);
      setNameDrafts(Object.fromEntries(next.map((logo) => [logo.id, logo.name])));
      setLoading(false);
    }).catch((caught) => {
      if (cancelled) return;
      setLoading(false);
      setError(errorText(caught));
    });
    return () => { cancelled = true; };
  }, [userId]);

  function markSaved(id: string): void {
    setRowState((current) => ({ ...current, [id]: { saved: true } }));
    window.setTimeout(() => setRowState((current) => ({ ...current, [id]: {} })), 1800);
  }

  function setSaving(id: string, saving: boolean): void {
    setSavingIds((current) => {
      const next = new Set(current);
      if (saving) next.add(id); else next.delete(id);
      return next;
    });
  }

  async function patchLogo(logo: BrandLogo, patch: { name?: string; active?: boolean; sort_order?: number }): Promise<void> {
    if (savingIds.size > 0) return;
    const previous = logos;
    const optimistic = logos.map((candidate) => candidate.id === logo.id ? { ...candidate, ...patch } : candidate);
    replaceLogos(optimistic, false);
    setRowState((current) => ({ ...current, [logo.id]: {} }));
    setSaving(logo.id, true);
    try {
      const saved = brandLogoSchema.parse(await jsonRequest<unknown>("/api/brand-logos", "PATCH", { id: logo.id, ...patch }));
      replaceLogos(logos.map((candidate) => candidate.id === logo.id ? saved : candidate), false);
      markSaved(logo.id);
    } catch (caught) {
      replaceLogos(previous, false);
      setNameDrafts((current) => ({ ...current, [logo.id]: logo.name }));
      setRowState((current) => ({ ...current, [logo.id]: { error: errorText(caught) } }));
    } finally {
      setSaving(logo.id, false);
    }
  }

  async function saveName(logo: BrandLogo): Promise<void> {
    const result = brandLogoNameSchema.safeParse(nameDrafts[logo.id] ?? logo.name);
    if (!result.success) {
      setRowState((current) => ({ ...current, [logo.id]: { error: result.error.issues[0]?.message ?? "Enter a valid name" } }));
      return;
    }
    setNameDrafts((current) => ({ ...current, [logo.id]: result.data }));
    if (result.data === logo.name) return;
    await patchLogo(logo, { name: result.data });
  }

  async function moveLogo(logo: BrandLogo, direction: -1 | 1): Promise<void> {
    if (savingIds.size > 0) return;
    const index = ordered.findIndex((candidate) => candidate.id === logo.id);
    const target = ordered[index + direction];
    if (!target) return;
    const previous = logos;
    const next = [...ordered];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    const reordered = next.map((candidate, nextIndex) => ({ ...candidate, sort_order: nextIndex }));
    const changed = reordered.filter((candidate, nextIndex) => candidate.sort_order !== ordered[nextIndex]?.sort_order);
    replaceLogos(reordered, false);
    setRowState((current) => ({ ...current, [logo.id]: {} }));
    setSavingIds(new Set(changed.map((candidate) => candidate.id)));
    try {
      await Promise.all(changed.map((candidate) => jsonRequest("/api/brand-logos", "PATCH", { id: candidate.id, sort_order: candidate.sort_order })));
      markSaved(logo.id);
    } catch (caught) {
      replaceLogos(previous, false);
      setRowState((current) => ({ ...current, [logo.id]: { error: errorText(caught) } }));
    } finally {
      setSavingIds(new Set());
    }
  }

  function fileName(file: File): string {
    const value = file.name.replace(/\.[^.]+$/u, "").trim().slice(0, 40);
    return value.length >= 2 ? value : "";
  }

  async function selectNewFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setNewFileBusy(true);
    setNewError(null);
    try {
      setNewPreview(await resizeBrandLogo(file));
      setNewName((current) => current || fileName(file));
    } catch (caught) {
      setNewPreview(null);
      setNewError(caught instanceof Error ? caught.message : "Unable to read this image");
    } finally {
      setNewFileBusy(false);
    }
  }

  async function addLogo(): Promise<void> {
    if (newBusy || newFileBusy) return;
    const name = brandLogoNameSchema.safeParse(newName);
    if (!name.success) { setNewError(name.error.issues[0]?.message ?? "Enter a valid name"); return; }
    if (!newPreview) { setNewError("Choose a logo image"); return; }
    setNewBusy(true);
    setNewError(null);
    try {
      const created = brandLogoSchema.parse(await jsonRequest<unknown>("/api/brand-logos", "POST", { name: name.data, data_url: newPreview, sort_order: ordered.length, active: true }));
      replaceLogos([...logos, created]);
      setNewName("");
      setNewPreview(null);
      markSaved(created.id);
    } catch (caught) {
      setNewError(errorText(caught));
    } finally {
      setNewBusy(false);
    }
  }

  async function removeLogoConfirmed(): Promise<void> {
    if (!removeLogo || removeBusy) return;
    setRemoveBusy(true);
    try {
       const response = removalResponseSchema.parse(await deleteRequest<unknown>(`/api/brand-logos/${encodeURIComponent(removeLogo.id)}`));
      replaceLogos(response.outcome === "deleted" ? logos.filter((logo) => logo.id !== removeLogo.id) : logos.map((logo) => logo.id === removeLogo.id ? { ...logo, active: false } : logo));
      setRemoveLogo(null);
      toast.show(response.message ?? "Brand logo removed.");
    } catch (caught) {
      toast.showError(caught);
    } finally {
      setRemoveBusy(false);
    }
  }

  if (user?.role !== "admin") return null;

  return <section className="mt-10 max-w-[960px] border-t border-rule pt-8" aria-labelledby="brand-logos-title">
    <header className="border-b border-rule pb-4"><h3 id="brand-logos-title" className="font-display text-xl font-bold">Brand logos on invoices</h3><p className="mt-2 text-[13px] text-muted">Shown in one row at the bottom of every invoice. Up to 7 logos.</p></header>
    {error ? <p className="border-b border-rule py-3 text-sm text-danger" role="alert">{error}</p> : null}
    {loading ? <p className="py-6 text-sm text-muted">Loading logos…</p> : <div className="grid gap-4 pt-5 sm:grid-cols-2 lg:grid-cols-3">
      {ordered.map((logo, index) => {
        const status = rowState[logo.id];
        const saving = savingIds.size > 0;
        return <article className="border border-rule bg-surface p-4" key={logo.id}>
          <div className="flex h-28 items-center justify-center border border-rule bg-bg p-2"><img className="max-h-[100px] max-w-full object-contain" src={logo.data_url} alt={logo.name} /></div>
          <div className="mt-4"><Input label="Name" maxLength={40} value={nameDrafts[logo.id] ?? logo.name} disabled={saving} onChange={(event) => setNameDrafts((current) => ({ ...current, [logo.id]: event.target.value }))} onBlur={() => void saveName(logo)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />{status?.error ? <p className="mt-2 text-xs text-danger" role="alert">{status.error}</p> : null}</div>
           <div className="mt-3 flex items-center justify-between gap-2 border-t border-rule pt-3"><div className="flex items-center gap-3"><Badge variant={logo.active ? "paid" : "cancelled"}>{logo.active ? "Active" : "Hidden"}</Badge><label className="flex min-h-11 items-center gap-2 text-sm text-muted"><input type="checkbox" role="switch" aria-label={`Hide ${logo.name}`} checked={!logo.active} disabled={saving} onChange={() => void patchLogo(logo, { active: !logo.active })} />Hide</label></div><div className="flex items-center gap-1"><Button variant="danger-link" size="inline" type="button" disabled={saving || removeBusy} onClick={() => setRemoveLogo(logo)}>Remove</Button><Button variant="ghost" size="icon" type="button" aria-label={`Move ${logo.name} left`} disabled={saving || index === 0} onClick={() => void moveLogo(logo, -1)}><ChevronLeft className="size-4" /></Button><Button variant="ghost" size="icon" type="button" aria-label={`Move ${logo.name} right`} disabled={saving || index === ordered.length - 1} onClick={() => void moveLogo(logo, 1)}><ChevronRight className="size-4" /></Button></div></div>
          {status?.saved ? <p className="mt-3 inline-flex items-center gap-1 text-xs text-muted" role="status"><Check className="size-3" />Saved</p> : null}
        </article>;
      })}
      <article className="border border-dashed border-rule bg-bg p-4">
        <h3 className="mb-3 font-medium">Add logo</h3><div className="flex h-28 items-center justify-center border border-rule bg-surface p-2">{newPreview ? <img className="max-h-[100px] max-w-full object-contain" src={newPreview} alt="New logo preview" /> : <span className="text-sm text-muted">No logo selected</span>}</div>
        <div className="mt-4"><FileInput accept="image/png,image/jpeg,image/webp" onChange={(event) => void selectNewFile(event)} disabled={newFileBusy || newBusy}>{newFileBusy ? "Resizing…" : newPreview ? "Choose another image" : "Choose logo image"}</FileInput></div>
        <div className="mt-3"><Input label="Name" required maxLength={40} value={newName} onChange={(event) => { setNewName(event.target.value); setNewError(null); }} placeholder="Logo name" /></div>
        {newError ? <p className="mt-2 text-xs text-danger" role="alert">{newError}</p> : null}
        <Button className="mt-3 w-full" variant="secondary" type="button" disabled={newFileBusy} loading={newBusy} onClick={() => void addLogo()}><Plus className="size-4" />Add logo</Button>
      </article>
    </div>}
    <BrandLogoRemoveSheet logo={removeLogo} open={removeLogo !== null} busy={removeBusy} onClose={() => { if (!removeBusy) setRemoveLogo(null); }} onRemove={removeLogoConfirmed} />
  </section>;
}

function BrandingSection({ notify, onDirtyChange }: { notify: (message: string) => void; onDirtyChange: (dirty: boolean) => void }) {
  const { theme, setTheme } = useTheme(); const { user } = useAuth(); const [draft, setDraft] = useState<ThemeUpdate>({ appName: theme.appName, accent: theme.accent, radius: theme.radius, font: theme.font, defaultMode: theme.defaultMode, logoDataUrl: theme.logoDataUrl }); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft({ appName: theme.appName, accent: theme.accent, radius: theme.radius, font: theme.font, defaultMode: theme.defaultMode, logoDataUrl: theme.logoDataUrl }), [theme]);
  const validation = useSchemaForm(themeUpdateSchema, draft);
  const [logoBusy, setLogoBusy] = useState(false);
  const light = accentForSurface(draft.accent, "light"); const dark = accentForSurface(draft.accent, "dark");
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (busy || logoBusy) return; const input = validation.validate(); if (!input) return; setBusy(true); setError(null); try { const value = themeSchema.parse(await jsonRequest<unknown>("/api/settings/theme", "PUT", input)); setTheme(value); onDirtyChange(false); notify("Branding saved"); } catch (caught) { validation.acceptServerError(caught); setError(errorText(caught)); } finally { setBusy(false); } }
  return <><form {...validation.formProps} className="max-w-[560px] space-y-5 pb-24" onSubmit={(event) => void save(event)}>
    <fieldset disabled={busy} className="space-y-5">
      <Input {...validation.field("appName")} label="App name" required maxLength={40} value={draft.appName} onChange={(event) => { onDirtyChange(true); setDraft({ ...draft, appName: event.target.value }); }} />
      <Field label="Accent colour"><ColorInput {...validation.field("accent")} value={draft.accent} showText onChange={(event) => { onDirtyChange(true); setDraft({ ...draft, accent: event.target.value }); }} />{validation.errors.accent ? <span className="mt-1 block text-sm text-danger">{validation.errors.accent}</span> : null}</Field>
      <Select {...validation.field("defaultMode")} label="Default mode" value={draft.defaultMode} onChange={(event) => { onDirtyChange(true); setDraft({ ...draft, defaultMode: event.target.value as ThemeUpdate["defaultMode"] }); }}><option value="auto">Auto</option><option value="light">Light</option><option value="dark">Dark</option></Select>
      <div data-validation-field="logoDataUrl" tabIndex={-1} onBlur={validation.field("logoDataUrl").onBlur}><LogoPicker kind="theme" value={draft.logoDataUrl} onBusyChange={setLogoBusy} onChange={(value) => { onDirtyChange(true); setDraft({ ...draft, logoDataUrl: value }); }} />{validation.errors.logoDataUrl ? <p className="text-sm text-danger">{validation.errors.logoDataUrl}</p> : null}</div>
    </fieldset>
    <div className="grid gap-4 sm:grid-cols-2">{([["Light", light], ["Dark", dark]] as const).map(([label, color]) => <div key={label} className="border border-rule p-4" style={{ borderTopColor: color ?? undefined }}><p className="font-semibold">{label} preview</p><Button className="mt-4" variant="primary" style={{ background: color ?? undefined, color: bestContrastText(color ?? "") ?? undefined }} type="button">Primary action</Button></div>)}</div>
    {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}<div className="sticky bottom-0 border-t border-rule bg-bg py-4"><Button className="w-full" variant="primary" type="submit" disabled={logoBusy} loading={busy}>Save branding</Button></div>
  </form>{user?.role === "admin" ? <BrandLogosSection /> : null}</>;
}

function DataAuditSection() {
  const [entries, setEntries] = useState<AuditEntry[]>([]); const [nextCursor, setNextCursor] = useState<string | null>(null); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [action, setAction] = useState(""); const [userId, setUserId] = useState(""); const [users, setUsers] = useState<AdminUser[]>([]); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const filters = { from: from || undefined, to: to || undefined, action: action.trim() || undefined, user: userId || undefined };
  const validation = useSchemaForm(auditQuerySchema, filters);
  async function load(reset = true) { const parsed = auditQuerySchema.safeParse({ ...filters, limit: "25", offset: !reset && nextCursor ? nextCursor : undefined }); if (!parsed.success) { setLoading(false); return; } setLoading(true); setError(null); try { const params = new URLSearchParams(); for (const [key, value] of Object.entries(parsed.data)) if (value !== undefined) params.set(key, String(value)); const payload = auditResponseSchema.parse(await apiRequest<unknown>(`/api/audit?${params.toString()}`)); const cursor = payload.next_cursor ?? null; setEntries((current) => reset ? payload.audit : [...current, ...payload.audit]); setNextCursor(cursor); } catch (caught) { validation.acceptServerError(caught); setError(errorText(caught)); } finally { setLoading(false); } }
  useEffect(() => { void apiRequest<{ users: AdminUser[] }>("/api/users").then((response) => setUsers(response.users)).catch(() => undefined); }, []);
  useEffect(() => { void load(true); }, [from, to, action, userId]);
  return <div className="max-w-[1100px] space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex gap-2"><Button variant="secondary" size="sm" type="button" onClick={() => { window.location.href = "/api/export/audit.csv"; }}>Export audit</Button><Button variant="secondary" size="sm" type="button" onClick={() => { window.location.href = "/api/export/sales.csv"; }}>Export sales</Button></div><p className="text-xs text-muted">Newest changes first</p></div>
    <form {...validation.formProps} className="grid gap-3 border-y border-rule py-4 sm:grid-cols-4" onSubmit={(event) => { event.preventDefault(); if (!loading && validation.validate()) void load(true); }}>
      <Input {...validation.field("from")} label="From" type="date" max={to || undefined} value={from} onChange={(event) => setFrom(event.target.value)} />
      <Input {...validation.field("to")} label="To" type="date" min={from || undefined} value={to} onChange={(event) => setTo(event.target.value)} />
      <Input {...validation.field("action")} label="Action" maxLength={60} placeholder="shop.archive" value={action} onChange={(event) => setAction(event.target.value)} />
      <Select {...validation.field("user")} label="User" value={userId} onChange={(event) => setUserId(event.target.value)}><option value="">All users</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</Select>
    </form>
    {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
    {validation.valid ? <><div className="overflow-x-auto border-y border-rule"><div className="hidden grid-cols-[1.2fr_1.2fr_1.2fr_1fr_2fr] gap-4 border-b border-rule px-3 py-3 text-xs font-semibold text-muted md:grid"><span>Time</span><span>User</span><span>Action</span><span>Shop</span><span>Details</span></div>{entries.length === 0 && !loading ? <p className="px-3 py-6 text-sm text-muted">No audit entries match these filters.</p> : entries.map((entry) => <details className="border-b border-rule last:border-b-0" key={entry.id}><summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-3 py-4 text-sm md:grid-cols-[1.2fr_1.2fr_1.2fr_1fr_2fr] md:items-center"><span>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(entry.at))}</span><span>{entry.user_name ?? "System"}</span><span>{entry.action}</span><span>{entry.shop_name ?? "—"}</span><span className="truncate text-muted">{entry.meta_json ?? "—"}</span></summary><pre className="overflow-x-auto border-t border-rule bg-surface px-3 py-3 text-xs text-muted">{entry.meta_json ?? "No details"}</pre></details>)}</div>{nextCursor ? <Button className="w-full sm:w-auto" variant="secondary" type="button" disabled={loading} onClick={() => void load(false)}>{loading ? "Loading" : "Load more"}</Button> : null}</> : null}
  </div>;
}

export function SettingsWorkspacePage() {
  const navigate = useNavigate(); const location = useLocation(); const { refreshShops } = useAuth(); const toast = useToast(); const [shops, setShops] = useState<Shop[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [dirty, setDirty] = useState(false); const [pendingNavigation, setPendingNavigation] = useState<string | null>(null);
  const section = sections.find((item) => item.path === location.pathname)?.id ?? "home";
  async function loadShops() { setLoading(true); setError(null); try { const response = await apiRequest<{ shops: Shop[] }>("/api/shops"); setShops(response.shops); await refreshShops(); } catch (caught) { setError(errorText(caught)); toast.showError(caught); } finally { setLoading(false); } }
  useEffect(() => { void loadShops(); }, []);
  useEffect(() => { if (location.pathname === "/settings" && window.matchMedia("(min-width: 768px)").matches) navigate("/settings/shops", { replace: true }); }, [location.pathname, navigate]);
  useEffect(() => { const handler = (event: BeforeUnloadEvent) => { if (!dirty) return; event.preventDefault(); event.returnValue = "Discard changes?"; }; window.addEventListener("beforeunload", handler); return () => window.removeEventListener("beforeunload", handler); }, [dirty]);
  useEffect(() => { const handler = (event: Event) => { if (!dirty) return; event.preventDefault(); setPendingNavigation((event as CustomEvent<{ to?: string }>).detail?.to ?? null); }; window.addEventListener("optical-pos:settings-navigation", handler); return () => window.removeEventListener("optical-pos:settings-navigation", handler); }, [dirty]);
  function notify(message: string) { toast.show(message); }
  function navigateGuarded(path: string) { if (dirty) setPendingNavigation(path); else navigate(path); }
  if (loading) return <Page width="list" className="py-10"><p className="text-sm text-muted">Loading settings…</p></Page>;
  if (error) return <Page width="form" className="py-10"><section className="border border-danger/30 bg-danger/10 p-5"><h1 className="font-semibold">Settings unavailable</h1><p className="mt-2 text-sm text-danger">{error}</p><Button className="mt-5" variant="primary" type="button" onClick={() => void loadShops()}>Try again</Button></section></Page>;
  const title = sections.find((item) => item.id === section)?.label;
   return <Page width="list" className="py-8 sm:py-10"><h1 className="font-display text-3xl font-bold">Settings</h1>{section === "home" ? <div className="mt-8 divide-y divide-rule border-y border-rule md:hidden">{sections.map((item) => <button className="flex min-h-14 w-full items-center justify-between py-4 text-left" key={item.id} type="button" onClick={() => navigateGuarded(item.path)}><span className="font-medium">{item.label}</span><ChevronRight className="size-4 text-muted" /></button>)}</div> : <><div className="mt-6 hidden overflow-x-auto border-b border-rule md:block"><nav className="flex min-w-max gap-6" aria-label="Settings sections">{sections.map((item) => <button className={`min-h-12 border-b-2 px-1 text-sm font-semibold ${section === item.id ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg"}`} key={item.id} type="button" onClick={() => navigateGuarded(item.path)}>{item.label}</button>)}</nav></div><div className="mt-6 flex items-center gap-2 md:hidden"><Button variant="ghost" size="icon" type="button" aria-label="Back to settings" onClick={() => navigateGuarded("/settings")}><ArrowLeft className="size-5" /></Button><h2 className="font-display text-2xl font-bold">{title}</h2></div><h2 className="mt-8 hidden font-display text-2xl font-bold md:block">{title}</h2><section className="mt-8">{section === "shops" ? <ShopsSection shops={shops} onChange={loadShops} notify={notify} onDirtyChange={setDirty} /> : section === "users" ? <UsersSection shops={shops} notify={notify} /> : section === "categories" ? <CategoriesSection /> : section === "branding" ? <BrandingSection notify={notify} onDirtyChange={setDirty} /> : <DataAuditSection />}</section></>}{pendingNavigation ? <DiscardChangesDialog onKeepEditing={() => setPendingNavigation(null)} onDiscard={() => { const path = pendingNavigation; setPendingNavigation(null); setDirty(false); navigate(path); }} /> : null}</Page>;
}
