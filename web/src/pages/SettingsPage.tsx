import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  catalogOptionsSchema,
  catalogResponseSchema,
  categoryInputSchema,
  auditResponseSchema,
  defaultTheme,
  generalSettingsSchema,
  shopInputSchema,
  themeSchema,
  type AdminUser,
  type AuditEntry,
  type CatalogOptions,
  type Category,
  type CategoryInput,
  type GeneralSettings,
  type Product,
  type ProductInput,
  type Shop,
  type ShopInput,
  type Theme,
  type ThemeUpdate
} from "../../../shared/schemas";
import { accentForSurface, bestContrastText, hasThemeAccentContrast } from "../../../shared/theme";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { useTheme } from "../theme/ThemeProvider";
import { useNavigate } from "react-router-dom";
import { ActionCard, Badge, Button, Checkbox, ColorInput, Field, FileInput, Input, Select, Textarea } from "../components/ui";

type SettingsSection = "home" | "shops" | "users" | "catalog" | "branding" | "tax" | "backup" | "audit";

const sectionLabels: Array<{ id: SettingsSection; label: string; description: string }> = [
  { id: "shops", label: "Shops", description: "Billing identity, UPI, GST, and invoice branding" },
  { id: "users", label: "Users", description: "People, roles, access, and sessions" },
  { id: "catalog", label: "Catalog", description: "Categories, products, and GST rates" },
  { id: "branding", label: "Branding", description: "App name, accent, logo, and appearance" },
  { id: "tax", label: "Tax & invoice", description: "Defaults and catalog options" },
  { id: "backup", label: "Backup", description: "Stream CSV exports and review D1 restore guidance" },
  { id: "audit", label: "Audit log", description: "Review administrative changes" }
];

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Something went wrong. Please try again.";
}

function displayIstDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata"
  }).format(new Date(value));
}

function blankShop(): ShopInput {
  return {
    name: "",
    legal_name: null,
    address: null,
    city: null,
    state: null,
    state_code: null,
    pincode: null,
    phone: null,
    email: null,
    gstin: null,
    tax_inclusive: true,
    upi_vpa: null,
    upi_payee_name: null,
    invoice_prefix: "SHOP",
    invoice_format: "{PREFIX}/{FY}/{SEQ4}",
    logo_data_url: null,
    invoice_accent: null,
    invoice_header: null,
    invoice_footer: null,
    invoice_terms: null,
    paper_size: "A4",
    active: true
  };
}

function shopDraft(shop: Shop | null): ShopInput {
  if (!shop) return blankShop();
  return {
    name: shop.name,
    legal_name: shop.legal_name,
    address: shop.address,
    city: shop.city,
    state: shop.state,
    state_code: shop.state_code,
    pincode: shop.pincode,
    phone: shop.phone,
    email: shop.email,
    gstin: shop.gstin,
    tax_inclusive: shop.tax_inclusive,
    upi_vpa: shop.upi_vpa,
    upi_payee_name: shop.upi_payee_name,
    invoice_prefix: shop.invoice_prefix,
    invoice_format: shop.invoice_format,
    logo_data_url: shop.logo_data_url,
    invoice_accent: shop.invoice_accent,
    invoice_header: shop.invoice_header,
    invoice_footer: shop.invoice_footer,
    invoice_terms: shop.invoice_terms,
    paper_size: shop.paper_size,
    active: shop.active
  };
}

async function resizeLogo(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file");

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 300 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser cannot resize this image");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.85, 0.72, 0.58, 0.45, 0.32]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= 150 * 1024) return dataUrl;
    }

    throw new Error("Please choose a smaller logo image");
  } finally {
    URL.revokeObjectURL(source);
  }
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
    </div>
  );
}

function LogoPicker({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function select(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await resizeLogo(file));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to read this image");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-token border border-border bg-bg">
        {value ? <img className="max-h-full max-w-full object-contain" src={value} alt="Selected logo" /> : <span className="text-xs text-muted">No logo</span>}
      </div>
      <div>
        <FileInput accept="image/png,image/jpeg,image/webp" onChange={(event) => void select(event)} disabled={busy}>
          {busy ? "Resizing…" : "Choose logo"}
        </FileInput>
        {value ? <Button className="ml-2" size="inline" variant="link" type="button" onClick={() => onChange(null)}>Remove</Button> : null}
        {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
      </div>
    </div>
  );
}

function ShopsSection({ shops, onChange, notify }: { shops: Shop[]; onChange: () => Promise<void>; notify: (message: string) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(shops[0]?.id ?? null);
  const [draft, setDraft] = useState<ShopInput>(() => shopDraft(shops[0] ?? null));
  const [isNew, setIsNew] = useState(shops.length === 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const selected = selectedId ? shops.find((shop) => shop.id === selectedId) ?? null : null;
    setDraft(shopDraft(selected));
  }, [selectedId, shops]);

  function editShop(id: string) {
    setSelectedId(id);
    setIsNew(false);
    setError(null);
  }

  function update<K extends keyof ShopInput>(key: K, value: ShopInput[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const input = shopInputSchema.parse(draft);
      if (isNew) {
        const created = await jsonRequest<Shop>("/api/shops", "POST", input);
        notify(`Created ${created.name}`);
      } else if (selectedId) {
        await jsonRequest(`/api/shops`, "PATCH", { id: selectedId, ...input });
        notify("Shop settings saved");
      }
      await onChange();
      setIsNew(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="space-y-2">
        {shops.map((shop) => (
          <ActionCard key={shop.id} className="w-full text-sm" selected={!isNew && selectedId === shop.id} type="button" onClick={() => editShop(shop.id)}>
            <span className="block font-medium">{shop.name}</span>
            <span className="mt-1 block text-xs text-muted">{shop.gstin ? "GST enabled" : "Invoice without GST"}</span>
          </ActionCard>
        ))}
        <Button className="w-full" variant="secondary" type="button" onClick={() => { setDraft(blankShop()); setSelectedId(null); setIsNew(true); setError(null); }}>
          + Add shop
        </Button>
      </aside>

      <form className="space-y-6" onSubmit={(event) => void submit(event)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Shop name" required value={draft.name} onChange={(event) => update("name", event.target.value)} />
          <Input label="Legal name" value={draft.legal_name ?? ""} onChange={(event) => update("legal_name", event.target.value || null)} />
          <Input label="Phone" inputMode="tel" value={draft.phone ?? ""} onChange={(event) => update("phone", event.target.value || null)} />
          <Input label="Email" type="email" value={draft.email ?? ""} onChange={(event) => update("email", event.target.value || null)} />
          <Textarea label="Address" value={draft.address ?? ""} onChange={(event) => update("address", event.target.value || null)} />
          <Input label="City" value={draft.city ?? ""} onChange={(event) => update("city", event.target.value || null)} />
          <Input label="State" value={draft.state ?? ""} onChange={(event) => update("state", event.target.value || null)} />
          <Input label="GST state code" inputMode="numeric" value={draft.state_code ?? ""} onChange={(event) => update("state_code", event.target.value || null)} />
          <Input label="Pincode" inputMode="numeric" value={draft.pincode ?? ""} onChange={(event) => update("pincode", event.target.value || null)} />
          <Input label="GSTIN" hint="Leave empty to issue bills without GST" value={draft.gstin ?? ""} onChange={(event) => update("gstin", event.target.value.toUpperCase() || null)} />
        </div>

        <div className="rounded-token border border-border bg-bg/50 p-5">
          <h3 className="font-medium">Tax, UPI, and invoice</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Input label="UPI ID" placeholder="shopname@bank" value={draft.upi_vpa ?? ""} onChange={(event) => update("upi_vpa", event.target.value || null)} />
            <Input label="UPI payee name" value={draft.upi_payee_name ?? ""} onChange={(event) => update("upi_payee_name", event.target.value || null)} />
            <Input label="Invoice prefix" required value={draft.invoice_prefix} onChange={(event) => update("invoice_prefix", event.target.value.toUpperCase())} />
            <Input label="Invoice format" hint="Available tokens: {PREFIX}, {FY}, {SEQ4}" required value={draft.invoice_format} onChange={(event) => update("invoice_format", event.target.value)} />
            <Select label="Paper size" value={draft.paper_size} onChange={(event) => update("paper_size", event.target.value as ShopInput["paper_size"])}><option value="A4">A4</option><option value="THERMAL80">Thermal 80 mm</option></Select>
            <Checkbox checked={draft.tax_inclusive} onChange={(event) => update("tax_inclusive", event.target.checked)}>Prices include GST when GSTIN is set</Checkbox>
            <Checkbox checked={draft.active} onChange={(event) => update("active", event.target.checked)}>Shop is active</Checkbox>
           <Field label="Invoice accent"><ColorInput value={draft.invoice_accent ?? defaultTheme.accent} onChange={(event) => update("invoice_accent", event.target.value)} /></Field>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
           <Textarea label="Invoice header" value={draft.invoice_header ?? ""} onChange={(event) => update("invoice_header", event.target.value || null)} />
           <Textarea label="Invoice footer" value={draft.invoice_footer ?? ""} onChange={(event) => update("invoice_footer", event.target.value || null)} />
           <Textarea label="Invoice terms" value={draft.invoice_terms ?? ""} onChange={(event) => update("invoice_terms", event.target.value || null)} />
          <div><p className="text-sm font-medium">Invoice logo</p><div className="mt-2"><LogoPicker value={draft.logo_data_url ?? null} onChange={(value) => update("logo_data_url", value)} /></div></div>
        </div>

        {error ? <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
        <Button variant="primary" type="submit" disabled={busy} loading={busy}>{busy ? "Saving…" : isNew ? "Create shop" : "Save shop"}</Button>
      </form>
    </div>
  );
}

function UsersSection({ users, shops, onChange, notify }: { users: AdminUser[]; shops: Shop[]; onChange: () => Promise<void>; notify: (message: string) => void }) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "shopkeeper">("shopkeeper");
  const [shopIds, setShopIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  function toggleShop(id: string) {
    setShopIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await jsonRequest("/api/users", "POST", { username, name, password, role, shop_ids: role === "shopkeeper" ? shopIds : [] });
      setName(""); setUsername(""); setPassword(""); setShopIds([]); notify("User created"); await onChange();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function patch(user: AdminUser, active: boolean) {
    setError(null);
    try { await jsonRequest("/api/users", "PATCH", { id: user.id, active }); notify(active ? "User activated" : "User deactivated"); await onChange(); } catch (caught) { setError(errorText(caught)); }
  }

  async function reset(user: AdminUser) {
    if (!resetPassword) return;
    setBusy(true); setError(null);
    try { await jsonRequest(`/api/users/${user.id}/reset-password`, "POST", { password: resetPassword }); notify("Password reset and sessions revoked"); setResetFor(null); setResetPassword(""); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function assign(user: AdminUser, nextShopIds: string[]) {
    setError(null);
    try { await jsonRequest(`/api/users/${user.id}/shops`, "PUT", { shop_ids: nextShopIds }); notify("Shop access updated"); await onChange(); } catch (caught) { setError(errorText(caught)); }
  }

  async function revoke(user: AdminUser) {
    setError(null);
    try { await jsonRequest(`/api/users/${user.id}/revoke-sessions`, "POST", {}); notify("Sessions revoked"); } catch (caught) { setError(errorText(caught)); }
  }

  return (
    <div className="space-y-8">
      <form className="rounded-token border border-border bg-bg/50 p-5" onSubmit={(event) => void create(event)}>
        <h3 className="font-medium">Add user</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Input label="Name" required value={name} onChange={(event) => setName(event.target.value)} />
          <Input label="Username" required autoCapitalize="none" value={username} onChange={(event) => setUsername(event.target.value)} />
          <Input label="Password or PIN" hint={role === "admin" ? "Admin: at least 10 characters" : "Shopkeeper: at least 6 characters; digits-only PINs are allowed"} type="password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          <Select label="Role" value={role} onChange={(event) => setRole(event.target.value as typeof role)}><option value="shopkeeper">Shopkeeper</option><option value="admin">Admin</option></Select>
        </div>
         {role === "shopkeeper" ? <div className="mt-4"><p className="text-sm font-medium">Assigned shops</p><div className="mt-2 flex flex-wrap gap-2">{shops.map((shop) => <Checkbox key={shop.id} variant="chip" checked={shopIds.includes(shop.id)} onChange={() => toggleShop(shop.id)}>{shop.name}</Checkbox>)}</div></div> : null}
        {error ? <p className="mt-4 rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
         <Button className="mt-5" variant="primary" type="submit" disabled={busy} loading={busy}>{busy ? "Creating…" : "Create user"}</Button>
      </form>

      <div className="space-y-3">
        {users.map((user) => (
          <article key={user.id} className="rounded-token border border-border bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><h3 className="font-medium">{user.name}</h3><p className="mt-1 text-sm text-muted">@{user.username} · {user.role}</p></div>
               <Badge variant={user.active ? "paid" : "cancelled"}>{user.active ? "Active" : "Inactive"}</Badge>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
               {user.role === "shopkeeper" ? shops.map((shop) => <Checkbox key={shop.id} variant="chip" compact checked={user.shop_ids.includes(shop.id)} onChange={(event) => void assign(user, event.target.checked ? [...user.shop_ids, shop.id] : user.shop_ids.filter((id) => id !== shop.id))}>{shop.name}</Checkbox>) : <span className="text-xs text-muted">All shops</span>}
            </div>
             <div className="mt-5 flex flex-wrap gap-2">
               <Button variant="secondary" size="sm" type="button" onClick={() => void patch(user, !user.active)}>{user.active ? "Deactivate" : "Activate"}</Button>
               <Button variant="secondary" size="sm" type="button" onClick={() => { setResetFor(resetFor === user.id ? null : user.id); setResetPassword(""); }}>Reset password/PIN</Button>
               <Button variant="secondary" size="sm" type="button" onClick={() => void revoke(user)}>Revoke sessions</Button>
             </div>
             {resetFor === user.id ? <div className="mt-4 flex flex-wrap gap-2"><Input className="min-w-60 flex-1" controlSize="sm" type="password" placeholder="New password or PIN" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} /><Button variant="primary" size="sm" type="button" disabled={busy || !resetPassword} onClick={() => void reset(user)}>Save reset</Button></div> : null}
          </article>
        ))}
      </div>
    </div>
  );
}

function CatalogSection({ categories, products, options, onChange, notify }: { categories: Category[]; products: Product[]; options: CatalogOptions; onChange: () => Promise<void>; notify: (message: string) => void }) {
  const [category, setCategory] = useState<CategoryInput>({ name: "", kind: "other", requires_rx: false, hsn: null, gst_rate_bp: 0, sort_order: 0, active: true });
  const [product, setProduct] = useState<ProductInput>({ category_id: categories[0]?.id ?? "", name: "", brand: null, default_price_paise: 0, hsn: null, gst_rate_bp: null, details_json: null, active: true });
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!product.category_id && categories[0]) setProduct((current) => ({ ...current, category_id: categories[0].id })); }, [categories, product.category_id]);

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const value = categoryInputSchema.parse(category);
      if (editingCategory) await jsonRequest("/api/catalog/categories", "PATCH", { id: editingCategory, ...value });
      else await jsonRequest("/api/catalog/categories", "POST", value);
      setCategory({ name: "", kind: "other", requires_rx: false, hsn: null, gst_rate_bp: 0, sort_order: 0, active: true }); setEditingCategory(null); notify("Category saved"); await onChange();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      if (editingProduct) await jsonRequest("/api/catalog/products", "PATCH", { id: editingProduct, ...product });
      else await jsonRequest("/api/catalog/products", "POST", product);
      setProduct({ category_id: categories[0]?.id ?? "", name: "", brand: null, default_price_paise: 0, hsn: null, gst_rate_bp: null, details_json: null, active: true }); setEditingProduct(null); notify("Product saved"); await onChange();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function toggleCategory(item: Category) { try { await jsonRequest("/api/catalog/categories", "PATCH", { id: item.id, active: !item.active }); notify("Category status updated"); await onChange(); } catch (caught) { setError(errorText(caught)); } }
  async function toggleProduct(item: Product) { try { await jsonRequest("/api/catalog/products", "PATCH", { id: item.id, active: !item.active }); notify("Product status updated"); await onChange(); } catch (caught) { setError(errorText(caught)); } }

  function editCategory(item: Category) { setEditingCategory(item.id); setCategory({ name: item.name, kind: item.kind, requires_rx: item.requires_rx, hsn: item.hsn, gst_rate_bp: item.gst_rate_bp, sort_order: item.sort_order, active: item.active }); }
  function editProduct(item: Product) { setEditingProduct(item.id); setProduct({ category_id: item.category_id, name: item.name, brand: item.brand, default_price_paise: item.default_price_paise, hsn: item.hsn, gst_rate_bp: item.gst_rate_bp, details_json: item.details_json, active: item.active }); }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-2">
        <form className="rounded-token border border-border bg-bg/50 p-5" onSubmit={(event) => void saveCategory(event)}>
          <div className="flex items-center justify-between gap-3"><h3 className="font-medium">{editingCategory ? "Edit category" : "Add category"}</h3>{editingCategory ? <Button size="inline" variant="link" type="button" onClick={() => { setEditingCategory(null); setCategory({ name: "", kind: "other", requires_rx: false, hsn: null, gst_rate_bp: 0, sort_order: 0, active: true }); }}>Cancel</Button> : null}</div>
           <div className="mt-4 grid gap-4 sm:grid-cols-2"><Input label="Name" required value={category.name} onChange={(event) => setCategory({ ...category, name: event.target.value })} /><Select label="Kind" value={category.kind} onChange={(event) => setCategory({ ...category, kind: event.target.value as CategoryInput["kind"] })}>{["frame", "lens", "contact_lens", "sunglasses", "accessory", "service", "other"].map((kind) => <option key={kind} value={kind}>{kind.replace("_", " ")}</option>)}</Select><Input label="GST rate (basis points)" hint="1200 = 12%" type="number" min="0" max="10000" step="1" value={category.gst_rate_bp} onChange={(event) => setCategory({ ...category, gst_rate_bp: Number(event.target.value) })} /><Input label="Sort order" type="number" value={category.sort_order} onChange={(event) => setCategory({ ...category, sort_order: Number(event.target.value) })} /><Input label="HSN" value={category.hsn ?? ""} onChange={(event) => setCategory({ ...category, hsn: event.target.value || null })} /><Checkbox checked={category.requires_rx} onChange={(event) => setCategory({ ...category, requires_rx: event.target.checked })}>Requires prescription</Checkbox></div>
           <Button className="mt-5" variant="primary" type="submit" disabled={busy} loading={busy}>{editingCategory ? "Save category" : "Add category"}</Button>
        </form>

        <form className="rounded-token border border-border bg-bg/50 p-5" onSubmit={(event) => void saveProduct(event)}>
          <div className="flex items-center justify-between gap-3"><h3 className="font-medium">{editingProduct ? "Edit product" : "Add product"}</h3>{editingProduct ? <Button size="inline" variant="link" type="button" onClick={() => setEditingProduct(null)}>Cancel</Button> : null}</div>
           <div className="mt-4 grid gap-4 sm:grid-cols-2"><Select label="Category" required value={product.category_id} onChange={(event) => setProduct({ ...product, category_id: event.target.value })}><option value="">Choose category</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select><Input label="Product name" required value={product.name} onChange={(event) => setProduct({ ...product, name: event.target.value })} /><Input label="Brand" value={product.brand ?? ""} onChange={(event) => setProduct({ ...product, brand: event.target.value || null })} /><Input label="Price (paise)" hint="₹100.00 = 10000 paise" type="number" min="0" step="1" value={product.default_price_paise} onChange={(event) => setProduct({ ...product, default_price_paise: Number(event.target.value) })} /><Input label="GST override (basis points)" hint="Leave blank to use category rate" type="number" min="0" max="10000" value={product.gst_rate_bp ?? ""} onChange={(event) => setProduct({ ...product, gst_rate_bp: event.target.value === "" ? null : Number(event.target.value) })} /><Input label="HSN" value={product.hsn ?? ""} onChange={(event) => setProduct({ ...product, hsn: event.target.value || null })} /></div>
           <Textarea label="Details JSON" hint="Optional defaults for lens type, index, coating, or frame details" value={product.details_json ?? ""} onChange={(event) => setProduct({ ...product, details_json: event.target.value || null })} />
           <Button className="mt-5" variant="primary" type="submit" disabled={busy || !product.category_id} loading={busy}>{editingProduct ? "Save product" : "Add product"}</Button>
        </form>
      </div>

      {error ? <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
      <div className="grid gap-6 lg:grid-cols-2">
         <div className="space-y-3"><h3 className="font-medium">Categories</h3>{categories.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-token border border-border p-4"><div><p className="font-medium">{item.name}</p><p className="mt-1 text-xs text-muted">{item.kind} · {item.gst_rate_bp} bp{item.requires_rx ? " · Rx required" : ""}</p></div><div className="flex gap-2"><Button variant="secondary" size="sm" type="button" onClick={() => editCategory(item)}>Edit</Button><Button variant="secondary" size="sm" type="button" onClick={() => void toggleCategory(item)}>{item.active ? "Deactivate" : "Activate"}</Button></div></div>)}</div>
         <div className="space-y-3"><h3 className="font-medium">Products</h3>{products.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-token border border-border p-4"><div><p className="font-medium">{item.name}</p><p className="mt-1 text-xs text-muted">{categories.find((category) => category.id === item.category_id)?.name ?? "Unknown category"} · {item.default_price_paise} paise</p></div><div className="flex gap-2"><Button variant="secondary" size="sm" type="button" onClick={() => editProduct(item)}>Edit</Button><Button variant="secondary" size="sm" type="button" onClick={() => void toggleProduct(item)}>{item.active ? "Deactivate" : "Activate"}</Button></div></div>)}</div>
      </div>
      <div className="rounded-token border border-border bg-bg/50 p-5"><h3 className="font-medium">Catalog options</h3><p className="mt-2 text-sm text-muted">Default lens types, indexes, and coatings are available to later sale screens.</p><p className="mt-3 text-xs text-muted">{options.lensTypes.length} lens types · {options.indexes.length} indexes · {options.coatings.length} coatings configured</p></div>
    </div>
  );
}

function BrandingSection({ theme, onSaved, notify }: { theme: Theme; onSaved: (theme: Theme) => void; notify: (message: string) => void }) {
  const [draft, setDraft] = useState<ThemeUpdate>({ appName: theme.appName, accent: theme.accent, radius: theme.radius, font: theme.font, defaultMode: theme.defaultMode, logoDataUrl: theme.logoDataUrl });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lightAccent = accentForSurface(draft.accent, "light");
  const darkAccent = accentForSurface(draft.accent, "dark");
  const themeContrast = hasThemeAccentContrast(draft.accent);

  useEffect(() => { setDraft({ appName: theme.appName, accent: theme.accent, radius: theme.radius, font: theme.font, defaultMode: theme.defaultMode, logoDataUrl: theme.logoDataUrl }); }, [theme]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
       if (!themeContrast) throw new Error("Choose an accent that meets WCAG AA contrast in light and dark mode");
      const result = themeSchema.parse(await jsonRequest<unknown>("/api/settings/theme", "PUT", draft));
      onSaved(result); notify("Branding saved");
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  return (
    <form className="space-y-6" onSubmit={(event) => void save(event)}>
      <div className="grid gap-4 sm:grid-cols-2"><Input label="App name" required value={draft.appName} onChange={(event) => setDraft({ ...draft, appName: event.target.value })} /><Field label="Accent colour" hint={themeContrast ? `Light ${lightAccent} · Dark ${darkAccent}` : "This colour fails WCAG AA in one or both modes"}><ColorInput value={draft.accent} showText onChange={(event) => setDraft({ ...draft, accent: event.target.value })} /></Field><Select label="Default mode" value={draft.defaultMode} onChange={(event) => setDraft({ ...draft, defaultMode: event.target.value as ThemeUpdate["defaultMode"] })}><option value="auto">Auto</option><option value="light">Light</option><option value="dark">Dark</option></Select></div>
      <div><p className="text-sm font-medium">App logo</p><div className="mt-2"><LogoPicker value={draft.logoDataUrl} onChange={(value) => setDraft({ ...draft, logoDataUrl: value })} /></div></div>
       <div className="grid gap-4 sm:grid-cols-2"><div className="branding-preview-light rounded-token border border-rule p-5" style={{ borderTopColor: lightAccent ?? undefined }}><p className="font-display text-lg font-bold">{draft.appName}</p><p className="mt-2 text-sm">Light preview</p><Button className="mt-4" variant="primary" style={{ background: lightAccent ?? undefined, color: bestContrastText(lightAccent ?? "") ?? undefined }} type="button">Primary action</Button></div><div className="branding-preview-dark rounded-token border border-rule p-5" style={{ borderTopColor: darkAccent ?? undefined }}><p className="font-display text-lg font-bold">{draft.appName}</p><p className="mt-2 text-sm">Dark preview</p><Button className="mt-4" variant="primary" style={{ background: darkAccent ?? undefined, color: bestContrastText(darkAccent ?? "") ?? undefined }} type="button">Primary action</Button></div></div>
      {error ? <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}
       <Button variant="primary" type="submit" disabled={busy || !themeContrast} loading={busy}>{busy ? "Saving…" : "Save branding"}</Button>
    </form>
  );
}

function TaxSection({ general, options, onSaved, notify }: { general: GeneralSettings; options: CatalogOptions; onSaved: (value: GeneralSettings, options: CatalogOptions) => void; notify: (message: string) => void }) {
  const [generalDraft, setGeneralDraft] = useState(general);
  const [optionsDraft, setOptionsDraft] = useState(options);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setGeneralDraft(general), [general]);
  useEffect(() => setOptionsDraft(options), [options]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const generalValue = generalSettingsSchema.parse(generalDraft);
      const optionsValue = catalogOptionsSchema.parse(optionsDraft);
      await Promise.all([
        jsonRequest("/api/settings/general", "PUT", generalValue),
        jsonRequest("/api/settings/catalog_options", "PUT", optionsValue)
      ]);
      onSaved(generalValue, optionsValue); notify("Tax and invoice defaults saved");
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  function listValue(value: string[]): string { return value.join("\n"); }
  function parseList(value: string): string[] { return value.split("\n").map((item) => item.trim()).filter(Boolean); }

  return <form className="space-y-6" onSubmit={(event) => void save(event)}><div className="grid gap-4 sm:grid-cols-2"><Input label="App name default" value={generalDraft.appName} onChange={(event) => setGeneralDraft({ ...generalDraft, appName: event.target.value })} /><Input label="Invoice default format" value={generalDraft.invoiceDefaultFormat} onChange={(event) => setGeneralDraft({ ...generalDraft, invoiceDefaultFormat: event.target.value })} /><Select label="Default paper size" value={generalDraft.invoiceDefaultPaperSize} onChange={(event) => setGeneralDraft({ ...generalDraft, invoiceDefaultPaperSize: event.target.value as GeneralSettings["invoiceDefaultPaperSize"] })}><option value="A4">A4</option><option value="THERMAL80">Thermal 80 mm</option></Select><Checkbox checked={generalDraft.defaultTaxInclusive} onChange={(event) => setGeneralDraft({ ...generalDraft, defaultTaxInclusive: event.target.checked })}>New shops default to tax-inclusive prices</Checkbox></div><div className="grid gap-4 md:grid-cols-3"><Textarea label="Lens types" hint="One option per line" value={listValue(optionsDraft.lensTypes)} onChange={(event) => setOptionsDraft({ ...optionsDraft, lensTypes: parseList(event.target.value) })} /><Textarea label="Indexes" hint="One option per line" value={listValue(optionsDraft.indexes)} onChange={(event) => setOptionsDraft({ ...optionsDraft, indexes: parseList(event.target.value) })} /><Textarea label="Coatings" hint="One option per line" value={listValue(optionsDraft.coatings)} onChange={(event) => setOptionsDraft({ ...optionsDraft, coatings: parseList(event.target.value) })} /></div>{error ? <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{error}</p> : null}<Button variant="primary" type="submit" disabled={busy} loading={busy}>{busy ? "Saving…" : "Save defaults"}</Button></form>;
}

function AuditSection({ entries }: { entries: AuditEntry[] }) {
  return (
    <div className="space-y-3">
      {entries.length === 0 ? <div className="rounded-token border border-border bg-bg/50 p-5 text-sm text-muted">No administrative changes have been recorded yet.</div> : null}
      {entries.map((entry) => (
        <article key={entry.id} className="rounded-token border border-border bg-bg/50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-medium">{entry.action}</p>
              <p className="mt-1 text-xs text-muted">{entry.user_name ?? "System"}{entry.shop_name ? ` · ${entry.shop_name}` : ""}</p>
            </div>
            <time className="text-xs text-muted" dateTime={entry.at}>{displayIstDate(entry.at)}</time>
          </div>
          {entry.meta_json ? <pre className="mt-3 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded border border-border bg-bg p-3 text-xs text-muted">{entry.meta_json}</pre> : null}
        </article>
      ))}
    </div>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const [section, setSection] = useState<SettingsSection>("home");
  const [shops, setShops] = useState<Shop[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptions>({ lensTypes: [], indexes: [], coatings: [] });
  const [general, setGeneral] = useState<GeneralSettings>({ appName: theme.appName, defaultTaxInclusive: true, invoiceDefaultFormat: "{PREFIX}/{FY}/{SEQ4}", invoiceDefaultPaperSize: "A4" });
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedSection = useMemo(() => sectionLabels.find((item) => item.id === section), [section]);

  async function loadAll() {
    setLoading(true); setError(null);
    try {
      const [shopsResponse, usersResponse, catalogResponse, generalResponse, optionsResponse, themeResponse, auditResponse] = await Promise.all([
        apiRequest<{ shops: Shop[] }>("/api/shops"),
        apiRequest<{ users: AdminUser[] }>("/api/users"),
        apiRequest<unknown>("/api/catalog?include_inactive=1"),
        apiRequest<unknown>("/api/settings/general"),
        apiRequest<unknown>("/api/settings/catalog_options"),
        apiRequest<unknown>("/api/settings/theme"),
        apiRequest<unknown>("/api/audit")
      ]);
      const catalog = catalogResponseSchema.parse(catalogResponse);
      setShops(shopsResponse.shops);
      setUsers(usersResponse.users);
      setCategories(catalog.categories);
      setProducts(catalog.products);
      setCatalogOptions(catalogOptionsSchema.parse(optionsResponse));
      setGeneral(generalSettingsSchema.parse(generalResponse));
      const nextTheme = themeSchema.parse(themeResponse);
      setTheme(nextTheme);
      setAudit(auditResponseSchema.parse(auditResponse).audit);
    } catch (caught) { setError(errorText(caught)); } finally { setLoading(false); }
  }

  useEffect(() => { void loadAll(); }, []);
  useEffect(() => { if (section === "backup") navigate("/settings/backup"); }, [navigate, section]);

  function notify(message: string) { setNotice(message); window.setTimeout(() => setNotice(null), 2600); }

  if (loading) return <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8"><p className="text-sm text-muted">Loading settings…</p></main>;
  if (error) return <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8"><section className="rounded-token border border-danger/30 bg-danger/10 p-5"><h1 className="font-semibold">Settings unavailable</h1><p className="mt-2 text-sm text-danger">{error}</p><Button className="mt-5" variant="primary" type="button" onClick={() => void loadAll()}>Try again</Button></section></main>;

  return <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12"><div className="flex flex-col gap-8 lg:flex-row"><aside className="lg:w-64 lg:shrink-0"><p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Admin settings</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Make the workspace yours.</h1><nav className="mt-8 space-y-1">{sectionLabels.map((item) => <ActionCard key={item.id} className="w-full" variant="navigation" selected={section === item.id} type="button" onClick={() => setSection(item.id)}><span className="block text-sm font-medium">{item.label}</span><span className="mt-1 block text-xs leading-5 opacity-80">{item.description}</span></ActionCard>)}</nav></aside><section className="min-w-0 flex-1 rounded-token border border-border bg-surface/90 p-6 sm:p-8">{selectedSection ? <SectionHeading title={selectedSection.label} description={selectedSection.description} /> : null}<div className="mt-8">{section === "home" ? <div className="grid gap-4 sm:grid-cols-2">{sectionLabels.map((item) => <ActionCard key={item.id} className="p-5" type="button" onClick={() => setSection(item.id)}><p className="font-medium">{item.label}</p><p className="mt-2 text-sm leading-6 text-muted">{item.description}</p></ActionCard>)}</div> : null}{section === "shops" ? <ShopsSection shops={shops} onChange={loadAll} notify={notify} /> : null}{section === "users" ? <UsersSection users={users} shops={shops} onChange={loadAll} notify={notify} /> : null}{section === "catalog" ? <CatalogSection categories={categories} products={products} options={catalogOptions} onChange={loadAll} notify={notify} /> : null}{section === "branding" ? <BrandingSection theme={theme} onSaved={setTheme} notify={notify} /> : null}{section === "tax" ? <TaxSection general={general} options={catalogOptions} onSaved={(value, nextOptions) => { setGeneral(value); setCatalogOptions(nextOptions); }} notify={notify} /> : null}{section === "backup" ? <div className="rounded-token border border-border bg-bg/50 p-5"><p className="font-medium">Backup and export</p><p className="mt-2 text-sm leading-6 text-muted">The export workspace is reserved for a later phase. No data is changed here.</p></div> : null}{section === "audit" ? <AuditSection entries={audit} /> : null}</div></section></div>{notice ? <div className="fixed bottom-5 left-1/2 z-10 -translate-x-1/2 rounded-full bg-text px-5 py-3 text-sm text-surface" role="status">{notice}</div> : null}</main>;
}
