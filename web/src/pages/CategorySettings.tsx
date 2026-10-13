import { useMemo, useState, type FormEvent } from "react";
import { categoryInputSchema, type Category } from "../../../shared/schemas";
import { ApiError, jsonRequest } from "../lib/api";
import { Badge, Button, Checkbox, EmptyState, Input } from "../components/ui";

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

export function CategorySettings({ categories, onChange, notify }: { categories: Category[]; onChange: () => Promise<void>; notify: (message: string) => void }) {
  const [name, setName] = useState("");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const ordered = useMemo(() => [...categories].sort((left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name)), [categories]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const input = categoryInputSchema.parse({ name, active, sort_order: ordered.length ? ordered[ordered.length - 1].sort_order + 1 : 0 });
      await jsonRequest("/api/categories", "POST", input);
      setName("");
      setActive(true);
      notify("Category added");
      await onChange();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function patch(category: Category, values: { active?: boolean; sort_order?: number; name?: string }) {
    setBusy(true);
    setError(null);
    try {
      await jsonRequest("/api/categories", "PATCH", { id: category.id, ...values });
      if (values.name !== undefined) { setEditingId(null); setEditingName(""); }
      notify(values.name !== undefined ? "Category name saved" : values.active === undefined ? "Category order saved" : "Category status updated");
      await onChange();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, direction: -1 | 1) {
    if (!ordered[index + direction]) return;
    setBusy(true);
    setError(null);
    try {
      const reordered = [...ordered];
      const [current] = reordered.splice(index, 1);
      if (!current) return;
      reordered.splice(index + direction, 0, current);
      await Promise.all(reordered.map((category, nextIndex) => jsonRequest("/api/categories", "PATCH", { id: category.id, sort_order: nextIndex })));
      notify("Category order saved");
      await onChange();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-8">
    <form className="rounded-token border border-border bg-bg/50 p-5" onSubmit={(event) => void add(event)}>
      <h3 className="font-medium">Add category</h3>
      <div className="mt-4 flex flex-wrap items-end gap-4"><Input label="Name" required value={name} onChange={(event) => setName(event.target.value)} /><Checkbox checked={active} onChange={(event) => setActive(event.target.checked)}>Active</Checkbox><Button variant="primary" type="submit" loading={busy}>Add category</Button></div>
    </form>
    {error ? <p className="rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert">{error}</p> : null}
    {ordered.length === 0 ? <EmptyState title="No categories yet" description="Add the first category name for sale entry." /> : <div className="space-y-2">
      {ordered.map((category, index) => <article key={category.id} className="flex flex-wrap items-center justify-between gap-3 rounded-token border border-border bg-surface p-4">
        <div className="min-w-0 flex-1">{editingId === category.id ? <div className="flex flex-wrap items-end gap-2"><Input label="Category name" value={editingName} onChange={(event) => setEditingName(event.target.value)} /><Button variant="primary" size="sm" type="button" disabled={busy || !editingName.trim()} onClick={() => void patch(category, { name: editingName })}>Save name</Button><Button variant="secondary" size="sm" type="button" onClick={() => setEditingId(null)}>Cancel</Button></div> : <><p className="font-medium">{category.name}</p><p className="mt-1 text-xs text-muted">Position {index + 1} · {category.active ? "Shown in sales" : "Hidden from sales"}</p></>}</div>
        <div className="flex flex-wrap items-center gap-2"><Badge variant={category.active ? "paid" : "cancelled"}>{category.active ? "Active" : "Inactive"}</Badge>{editingId !== category.id ? <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => { setEditingId(category.id); setEditingName(category.name); }}>Edit name</Button> : null}<Button variant="secondary" size="sm" type="button" disabled={busy || index === 0} onClick={() => void move(index, -1)}>Move up</Button><Button variant="secondary" size="sm" type="button" disabled={busy || index === ordered.length - 1} onClick={() => void move(index, 1)}>Move down</Button><Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void patch(category, { active: !category.active })}>{category.active ? "Deactivate" : "Activate"}</Button></div>
      </article>)}
    </div>}
  </div>;
}
