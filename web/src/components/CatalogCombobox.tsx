import { Pencil } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { BottomSheet, Button, Input } from "./ui";
import { categoryInputSchema } from "../../../shared/schemas";
import { useSchemaForm } from "../hooks/useSchemaForm";

export interface CatalogOption {
  id: string;
  label: string;
}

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
}

export function CreatableCombobox({
  label,
  value,
  options,
  placeholder,
  canCreate = false,
  canRename = false,
  createLabel,
  onChange,
  onCreate,
  onRename,
  name,
  validationAliases,
  error: fieldError,
  onBlur,
  onQueryChange
}: CreatableComboboxProps) {
  const [open, setOpen] = useState(false);
  const errorId = useId();
  const [query, setQuery] = useState(value?.label ?? "");
  const [renameOption, setRenameOption] = useState<CatalogOption | null>(null);
  const [renameText, setRenameText] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = useSchemaForm(categoryInputSchema.pick({ name: true }), { name: query });
  const renameValidation = useSchemaForm(categoryInputSchema.pick({ name: true }), { name: renameText });

  useEffect(() => { if (value) setQuery(value.label); }, [value?.id, value?.label]);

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
    if (!onCreate || createBusy || exact) return;
    const input = validation.validate();
    if (!input) return;
    setCreateBusy(true);
    setError(null);
    try {
      choose(await onCreate(input.name));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create this option.");
      validation.acceptServerError(caught);
    } finally { setCreateBusy(false); }
  }

  function beginRename(option: CatalogOption) {
    setRenameOption(option);
    setRenameText(option.label);
    setError(null);
    renameValidation.reset();
  }

  async function rename() {
    if (!renameOption || !onRename || renameBusy) return;
    const input = renameValidation.validate();
    if (!input) return;
    setRenameBusy(true);
    setError(null);
    try {
      choose(await onRename(renameOption, input.name));
      setRenameOption(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to rename this option.");
      renameValidation.acceptServerError(caught);
    } finally {
      setRenameBusy(false);
    }
  }

  return <div className="relative" ref={(element) => { validation.ref.current = element; }}>
    <label className="block text-sm font-medium text-fg">
      <span className="text-[13px] font-medium text-muted">{label}</span>
      <input
        name={name}
        data-validation-field={`name ${validationAliases ?? ""}`}
        aria-invalid={Boolean(fieldError || validation.errors.name || error)}
        aria-describedby={fieldError || validation.errors.name || error ? errorId : undefined}
        onBlur={() => { const trimmed = query.trim(); setQuery(trimmed); onQueryChange?.(trimmed); if (!exact && trimmed) validation.field("name").onBlur(); onBlur?.(); }}
        disabled={createBusy}
        onKeyDown={(event) => { if (event.key === "Enter" && open) { event.preventDefault(); const match = filtered.find((option) => option.label.toLocaleLowerCase() === query.trim().toLocaleLowerCase()); if (match) choose(match); else if (canCreate) void create(); } }}
        className="mt-2 h-12 w-full rounded-token border border-rule bg-surface px-3 text-base text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        placeholder={placeholder}
        minLength={2}
        maxLength={40}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => { setQuery(event.target.value); onQueryChange?.(event.target.value); setOpen(true); }}
      />
    </label>
    {open ? <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto border border-rule bg-surface p-1" role="listbox">
      {filtered.map((option) => <div className="flex items-center gap-1" key={option.id}>
        <button className="min-h-11 min-w-0 flex-1 px-3 text-left text-sm text-fg hover:bg-bg" type="button" role="option" aria-selected={value?.id === option.id} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>{option.label}</button>
        {canRename && onRename ? <button className="grid size-11 shrink-0 place-items-center text-muted hover:bg-bg hover:text-fg" type="button" aria-label={`Rename ${option.label}`} onMouseDown={(event) => event.preventDefault()} onClick={() => beginRename(option)}><Pencil className="size-4" /></button> : null}
      </div>)}
      {canCreate && onCreate && query.trim() && !exact ? <button disabled={createBusy} className="min-h-11 w-full border-t border-rule px-3 text-left text-sm font-medium text-fg" type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => void create()}>{createBusy ? "Saving…" : `+ ${createLabel} “${query.trim()}”`}</button> : null}
      {filtered.length === 0 && !(canCreate && onCreate && query.trim()) ? <p className="px-3 py-3 text-sm text-muted">No matches.</p> : null}
    </div> : null}
    {fieldError || validation.errors.name || error ? <p id={errorId} className="mt-1 text-[13px] text-danger" role="alert">{fieldError ?? validation.errors.name ?? error}</p> : null}
    <BottomSheet open={Boolean(renameOption)} title={`Rename ${label.toLocaleLowerCase()}`} onClose={() => setRenameOption(null)}>
      <div ref={(element) => { renameValidation.ref.current = element; }} className="space-y-4"><Input {...renameValidation.field("name")} label={`${label} name`} maxLength={40} autoFocus value={renameText} onChange={(event) => setRenameText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void rename(); } }} />{error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}<Button className="w-full" variant="primary" type="button" loading={renameBusy} onClick={() => void rename()}>Save name</Button></div>
    </BottomSheet>
  </div>;
}

export { CreatableCombobox as CatalogCombobox };
