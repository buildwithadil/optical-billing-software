import { useMemo, useState, type FormEvent } from "react";
import { categoryInputSchema, lensNameInputSchema, type Category, type LensName } from "../../../shared/schemas";
import { ApiError, jsonRequest } from "../lib/api";
import { Badge, Button, EmptyState, Input, Select } from "../components/ui";

function errorText(error: unknown): string { return error instanceof ApiError ? error.message : "Something went wrong. Please try again."; }

interface CatalogSettingsProps {
  categories: Category[];
  lensNames?: LensName[];
  onChange: () => Promise<void>;
  notify: (message: string) => void;
}

export function CategorySettings({ categories, lensNames = [], onChange, notify }: CatalogSettingsProps) {
  const [categoryName, setCategoryName] = useState("");
  const [categoryKind, setCategoryKind] = useState<Category["kind"]>("other");
  const [categoryRequiresRx, setCategoryRequiresRx] = useState(false);
  const [lensName, setLensName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: "category" | "lens"; id: string; name: string } | null>(null);
  const orderedCategories = useMemo(() => [...categories].sort((left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name)), [categories]);
  const orderedLensNames = useMemo(() => [...lensNames].sort((left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name)), [lensNames]);

  async function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const input = categoryInputSchema.parse({ name: categoryName, kind: categoryKind, requires_rx: categoryRequiresRx, sort_order: orderedCategories.length ? orderedCategories[orderedCategories.length - 1].sort_order + 1 : 0, active: true });
      await jsonRequest("/api/categories", "POST", input); setCategoryName(""); setCategoryKind("other"); setCategoryRequiresRx(false); notify("Category added"); await onChange();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function addLensName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      await jsonRequest("/api/lens-names", "POST", lensNameInputSchema.parse({ name: lensName })); setLensName(""); notify("Lens name added"); await onChange();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function patch(kind: "category" | "lens", id: string, values: Record<string, unknown>, message: string) {
    setBusy(true); setError(null);
    try { await jsonRequest(kind === "category" ? "/api/categories" : "/api/lens-names", "PATCH", { id, ...values }); setEditing(null); notify(message); await onChange(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function move(kind: "category" | "lens", index: number, direction: -1 | 1) {
    const ordered = kind === "category" ? orderedCategories : orderedLensNames;
    const next = ordered[index + direction];
    const current = ordered[index];
    if (!current || !next) return;
    const reordered = [...ordered]; const [removed] = reordered.splice(index, 1); if (!removed) return; reordered.splice(index + direction, 0, removed);
    setBusy(true); setError(null);
    try {
      await Promise.all(reordered.map((item, nextIndex) => jsonRequest(kind === "category" ? "/api/categories" : "/api/lens-names", "PATCH", { id: item.id, sort_order: nextIndex })));
      notify(`${kind === "category" ? "Category" : "Lens name"} order saved`); await onChange();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  function list(kind: "category" | "lens") {
    const ordered = kind === "category" ? orderedCategories : orderedLensNames;
    return ordered.length === 0 ? <EmptyState title={kind === "category" ? "No categories yet" : "No lens names yet"} description={`Add ${kind === "category" ? "a category" : "a lens name"} for sale entry.`} /> : <div className="space-y-2">{ordered.map((item, index) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-token border border-border bg-surface p-4"><div className="min-w-0 flex-1">{editing?.kind === kind && editing.id === item.id ? <div className="flex flex-wrap items-end gap-2"><Input label={`${kind === "category" ? "Category" : "Lens"} name`} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /><Button variant="primary" size="sm" type="button" disabled={busy || !editing.name.trim()} onClick={() => void patch(kind, item.id, { name: editing.name }, `${kind === "category" ? "Category" : "Lens name"} renamed`)}>Save name</Button><Button variant="secondary" size="sm" type="button" onClick={() => setEditing(null)}>Cancel</Button></div> : <><p className="font-medium">{item.name}</p><p className="mt-1 text-xs text-muted">Position {index + 1} · {item.active ? "Shown in sales" : "Hidden from sales"}{kind === "category" && "kind" in item ? ` · ${item.kind}` : ""}</p></>}</div><div className="flex flex-wrap items-center gap-2"><Badge variant={item.active ? "paid" : "cancelled"}>{item.active ? "Active" : "Hidden"}</Badge>{editing?.id !== item.id ? <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => setEditing({ kind, id: item.id, name: item.name })}>Rename</Button> : null}<Button variant="secondary" size="sm" type="button" disabled={busy || index === 0} onClick={() => void move(kind, index, -1)}>Move up</Button><Button variant="secondary" size="sm" type="button" disabled={busy || index === ordered.length - 1} onClick={() => void move(kind, index, 1)}>Move down</Button><Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void patch(kind, item.id, { active: !item.active }, item.active ? "Hidden from sales" : "Shown in sales")}>{item.active ? "Hide" : "Show"}</Button></div></article>)}</div>;
  }

  return <div className="space-y-8"><div><h3 className="font-display text-xl font-bold">Categories &amp; lenses</h3><p className="mt-2 text-sm text-muted">Manage the names that appear while creating a sale.</p></div>{error ? <p className="rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert">{error}</p> : null}<section className="space-y-4"><form className="rounded-token border border-border bg-bg/50 p-5" onSubmit={(event) => void addCategory(event)}><h3 className="font-medium">Add category</h3><div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end"><Input label="Category name" required value={categoryName} onChange={(event) => setCategoryName(event.target.value)} /><Select label="Type" value={categoryKind} onChange={(event) => setCategoryKind(event.target.value as Category["kind"])}><option value="other">Other</option><option value="frame">Frame</option><option value="lens">Lens</option><option value="contact_lens">Contact lens</option><option value="sunglasses">Sunglasses</option><option value="accessory">Accessory</option><option value="service">Service</option></Select><Button variant="primary" type="submit" loading={busy}>Add category</Button></div><label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={categoryRequiresRx} onChange={(event) => setCategoryRequiresRx(event.target.checked)} /> Requires prescription</label></form>{list("category")}</section><section className="space-y-4"><form className="rounded-token border border-border bg-bg/50 p-5" onSubmit={(event) => void addLensName(event)}><h3 className="font-medium">Add lens name</h3><div className="mt-4 flex flex-wrap items-end gap-4"><Input label="Lens name" required minLength={2} maxLength={40} value={lensName} onChange={(event) => setLensName(event.target.value)} /><Button variant="primary" type="submit" loading={busy}>Add lens name</Button></div></form>{list("lens")}</section></div>;
}
