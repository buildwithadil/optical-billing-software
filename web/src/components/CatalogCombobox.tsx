import { Pencil } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BottomSheet, Button, Input } from "./ui";

export interface CatalogOption {
  id: string;
  label: string;
}

interface CatalogComboboxProps {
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
}

export function CatalogCombobox({
  label,
  value,
  options,
  placeholder,
  canCreate = false,
  canRename = false,
  createLabel,
  onChange,
  onCreate,
  onRename
}: CatalogComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value?.label ?? "");
  const [renameOption, setRenameOption] = useState<CatalogOption | null>(null);
  const [renameText, setRenameText] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setQuery(value?.label ?? ""), [value]);

  const filtered = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return options.filter((option) => !search || option.label.toLocaleLowerCase().includes(search));
  }, [options, query]);
  const exact = options.some((option) => option.label.trim().toLocaleLowerCase() === query.trim().toLocaleLowerCase());

  function choose(option: CatalogOption) {
    onChange(option);
    setQuery(option.label);
    setOpen(false);
    setError(null);
  }

  async function create() {
    if (!onCreate || !query.trim() || exact) return;
    setError(null);
    try {
      choose(await onCreate(query.trim()));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create this option.");
    }
  }

  function beginRename(option: CatalogOption) {
    setRenameOption(option);
    setRenameText(option.label);
    setError(null);
  }

  async function rename() {
    if (!renameOption || !onRename || !renameText.trim()) return;
    setRenameBusy(true);
    setError(null);
    try {
      choose(await onRename(renameOption, renameText.trim()));
      setRenameOption(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to rename this option.");
    } finally {
      setRenameBusy(false);
    }
  }

  return <div className="relative">
    <label className="block text-sm font-medium text-fg">
      <span className="text-[13px] font-medium text-muted">{label}</span>
      <input
        className="mt-2 h-12 w-full rounded-token border border-rule bg-surface px-3 text-base text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        placeholder={placeholder}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
      />
    </label>
    {open ? <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-token border border-rule bg-surface p-1 shadow-lg" role="listbox">
      {filtered.map((option) => <div className="flex items-center gap-1" key={option.id}>
        <button className="min-h-11 min-w-0 flex-1 px-3 text-left text-sm text-fg hover:bg-bg" type="button" role="option" aria-selected={value?.id === option.id} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>{option.label}</button>
        {canRename && onRename ? <button className="grid size-11 shrink-0 place-items-center text-muted hover:bg-bg hover:text-fg" type="button" aria-label={`Rename ${option.label}`} onMouseDown={(event) => event.preventDefault()} onClick={() => beginRename(option)}><Pencil className="size-4" /></button> : null}
      </div>)}
      {canCreate && onCreate && query.trim() && !exact ? <button className="min-h-11 w-full border-t border-rule px-3 text-left text-sm font-medium text-fg" type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => void create()}>+ {createLabel} “{query.trim()}”</button> : null}
      {filtered.length === 0 && !(canCreate && onCreate && query.trim()) ? <p className="px-3 py-3 text-sm text-muted">No matches.</p> : null}
    </div> : null}
    {error ? <p className="mt-1 text-[13px] text-danger" role="alert">{error}</p> : null}
    <BottomSheet open={Boolean(renameOption)} title={`Rename ${label.toLocaleLowerCase()}`} onClose={() => setRenameOption(null)}>
      <div className="space-y-4"><Input label={`${label} name`} autoFocus value={renameText} onChange={(event) => setRenameText(event.target.value)} /><Button className="w-full" variant="primary" type="button" disabled={!renameText.trim() || renameBusy} loading={renameBusy} onClick={() => void rename()}>Save name</Button></div>
    </BottomSheet>
  </div>;
}
