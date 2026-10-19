import { Check, ChevronDown, Pencil, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { catalogNameSchema } from "../../../shared/schemas";
import { BottomSheet, Input, Skeleton } from "./ui";

export interface CatalogOption { id: string; label: string; }

interface CreatableComboboxProps {
  name?: string;
  validationAliases?: string;
  error?: string | null;
  onBlur?: () => void;
  onQueryChange?: (value: string) => void;
  label: string;
  value: CatalogOption | null;
  options: CatalogOption[];
  placeholder: string;
  canCreate?: boolean;
  canRename?: boolean;
  createLabel: string;
  onChange: (option: CatalogOption) => void;
  onCreate?: (name: string) => Promise<CatalogOption>;
  onRename?: (option: CatalogOption, name: string) => Promise<CatalogOption>;
  recentKey?: string;
  loading?: boolean;
}

function recentIds(key: string | undefined): string[] {
  if (!key) return [];
  try { const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(0, 5) : []; } catch { return []; }
}

function saveRecent(key: string | undefined, id: string): void {
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify([id, ...recentIds(key).filter((value) => value !== id)].slice(0, 5))); } catch { /* Device storage is optional. */ }
}

export function CreatableCombobox({
  label, value, options, placeholder, canCreate = false, canRename = false, createLabel, onChange, onCreate, onRename,
  name, validationAliases, error: fieldError, onBlur, onQueryChange, recentKey, loading = false
}: CreatableComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value?.label ?? "");
  const [highlighted, setHighlighted] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busy, setBusy] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const errorId = `catalog-picker-${label.replaceAll(" ", "-").toLocaleLowerCase()}-error`;

  useEffect(() => { if (value) setQuery(value.label); }, [value?.id, value?.label]);
  useEffect(() => { if (open) requestAnimationFrame(() => searchRef.current?.focus()); }, [open]);

  const filtered = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return options.filter((option) => !search || option.label.toLocaleLowerCase().includes(search));
  }, [options, query]);
  const recent = useMemo(() => {
    const byId = new Map(options.map((option) => [option.id, option]));
    return recentIds(recentKey).map((id) => byId.get(id)).filter((option): option is CatalogOption => Boolean(option));
  }, [options, recentKey, open]);
  const exact = options.find((option) => option.label.trim().toLocaleLowerCase() === query.trim().toLocaleLowerCase());
  const rows = filtered;

  function close(): void { setOpen(false); setEditingId(null); setRowError(null); onBlur?.(); requestAnimationFrame(() => triggerRef.current?.focus()); }
  function openPicker(): void { setQuery(""); setHighlighted(0); setRowError(null); setOpen(true); }
  function choose(option: CatalogOption): void { onChange(option); setQuery(option.label); onQueryChange?.(option.label); saveRecent(recentKey, option.id); close(); }
  function updateQuery(next: string): void { setQuery(next); onQueryChange?.(next); setHighlighted(0); setRowError(null); }

  async function create(): Promise<void> {
    if (!onCreate || busy || exact) return;
    const parsed = catalogNameSchema.safeParse(query);
    if (!parsed.success) { setRowError(parsed.error.issues[0]?.message ?? "Enter a valid name"); return; }
    setBusy(true); setRowError(null);
    try { choose(await onCreate(parsed.data)); } catch (caught) { setRowError(caught instanceof Error ? caught.message : "Unable to create this option."); } finally { setBusy(false); }
  }

  function beginRename(option: CatalogOption): void { setEditingId(option.id); setEditingName(option.label); setRowError(null); }
  async function saveRename(option: CatalogOption): Promise<void> {
    if (!onRename || busy) return;
    const parsed = catalogNameSchema.safeParse(editingName);
    if (!parsed.success) { setRowError(parsed.error.issues[0]?.message ?? "Enter a valid name"); return; }
    setBusy(true); setRowError(null);
    try { const updated = await onRename(option, parsed.data); setEditingId(null); choose(updated); } catch (caught) { setRowError(caught instanceof Error ? caught.message : "Unable to rename this option."); } finally { setBusy(false); }
  }

  function keyboard(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key === "ArrowDown") { event.preventDefault(); setHighlighted((index) => Math.min(index + 1, Math.max(rows.length - 1, 0))); return; }
    if (event.key === "ArrowUp") { event.preventDefault(); setHighlighted((index) => Math.max(index - 1, 0)); return; }
    if (event.key === "Enter") { event.preventDefault(); const selected = rows[highlighted]; if (selected) choose(selected); else if (canCreate) void create(); }
  }

  function optionRow(option: CatalogOption): ReactNode {
    if (editingId === option.id) return <div className="border-b border-rule p-2" key={option.id}><Input autoFocus value={editingName} maxLength={40} onChange={(event) => setEditingName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveRename(option); } if (event.key === "Escape") { event.preventDefault(); setEditingId(null); setRowError(null); } }} />{rowError ? <p className="mt-1 text-xs text-danger" role="alert">{rowError}</p> : null}</div>;
    return <div className="flex min-h-12 items-center border-b border-rule" key={option.id}><button className="flex min-h-12 min-w-0 flex-1 items-center gap-2 px-3 text-left text-sm hover:bg-surface" type="button" role="option" aria-selected={value?.id === option.id} onClick={() => choose(option)}><span className="min-w-0 flex-1 truncate">{option.label}</span>{value?.id === option.id ? <Check className="size-4 shrink-0" /> : null}</button>{canRename && onRename ? <button className="grid size-11 shrink-0 place-items-center text-muted hover:bg-surface" type="button" aria-label={`Rename ${option.label}`} onClick={() => beginRename(option)}><Pencil className="size-4" /></button> : null}</div>;
  }

  return <div className="relative">
    <input type="hidden" name={name} value={value?.id ?? ""} data-validation-field={`name ${validationAliases ?? ""}`} aria-invalid={Boolean(fieldError || rowError)} />
    <span className="mb-2 block text-[13px] font-medium text-muted">{label}</span>
    <button ref={triggerRef} className="flex h-12 w-full items-center gap-3 rounded-none border border-rule bg-surface px-3 text-left text-base text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg" type="button" aria-haspopup="dialog" aria-expanded={open} aria-describedby={fieldError ? errorId : undefined} onClick={openPicker}><span className={`min-w-0 flex-1 truncate ${value ? "" : "text-muted"}`}>{value?.label ?? placeholder}</span><ChevronDown className="size-4 shrink-0 text-muted" /></button>
    {fieldError ? <p id={errorId} className="mt-1 text-[13px] text-danger" role="alert">{fieldError}</p> : null}
    <BottomSheet open={open} title={label} onClose={close} className="h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[80vh] sm:max-w-[480px]">
      <div className="flex max-h-[calc(100dvh-7rem)] flex-col sm:max-h-[60vh]"><div className="sticky top-0 z-10 bg-bg pb-3"><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input ref={searchRef} className="h-12 w-full rounded-none border border-rule bg-surface pl-10 pr-3 text-base text-fg outline-none focus-visible:ring-2 focus-visible:ring-fg" value={query} placeholder={`Search ${label.toLocaleLowerCase()}`} onChange={(event) => updateQuery(event.target.value)} onKeyDown={keyboard} role="searchbox" /></div></div>
        <div className="min-h-0 flex-1 overflow-y-auto" role="listbox">{loading ? <div className="space-y-2 p-2">{[1, 2, 3, 4].map((item) => <Skeleton className="h-12" key={item} />)}</div> : <>{recent.length && !query.trim() ? <div><p className="border-b border-rule px-3 py-2 text-xs font-semibold text-muted">Recent</p>{recent.map(optionRow)}</div> : null}<p className="border-b border-rule px-3 py-2 text-xs font-semibold text-muted">All</p>{canCreate && onCreate && query.trim() && !exact ? <button className="flex min-h-12 w-full items-center border-b border-rule px-3 text-left text-sm font-medium hover:bg-surface" type="button" onClick={() => void create()} disabled={busy}>+ {createLabel} “{query.trim()}”</button> : null}{rows.map(optionRow)}{!rows.length && !(canCreate && onCreate && query.trim()) ? <p className="px-3 py-6 text-sm text-muted">Nothing here yet. Type a name to add it.</p> : null}</>}</div>
      </div>
    </BottomSheet>
  </div>;
}

export { CreatableCombobox as CatalogCombobox };
