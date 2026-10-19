import { useEffect, useState, type FormEvent } from "react";
import { customerCreateSchema, customerListQuerySchema, customerListResponseSchema, customerSchema, type Customer } from "../../../shared/schemas";
import { apiErrorMessage, ApiError, apiRequest, jsonRequest } from "../lib/api";
import { customerPrefill, type CustomerFormField } from "../lib/customerPrefill";
import { BottomSheet, Button, Input, ListRow, SearchField, useToast } from "./ui";
import { useSchemaForm } from "../hooks/useSchemaForm";

interface CustomerPickerProps {
  value: Customer | null;
  onChange: (customer: Customer | null) => void;
  disabled?: boolean;
}

function messageFor(error: unknown): string {
  return apiErrorMessage(error);
}

export function CustomerPicker({ value, onChange, disabled = false }: CustomerPickerProps) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [focusField, setFocusField] = useState<CustomerFormField>("name");
  const [error, setError] = useState<string | null>(null);
  const validation = useSchemaForm(customerCreateSchema, { name: newName, phone: newPhone });
  const searchValidation = useSchemaForm(customerListQuerySchema, { q: query });

  useEffect(() => {
    if (!adding) return;
    const timer = window.setTimeout(() => document.getElementById(`customer-add-${focusField}`)?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [adding, focusField]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || value || !customerListQuerySchema.safeParse({ q: trimmed }).success) {
      setResults([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void apiRequest<unknown>(`/api/customers?q=${encodeURIComponent(trimmed)}&limit=20`)
        .then((payload) => {
          if (cancelled) return;
          const parsed = customerListResponseSchema.parse(payload);
          setResults(parsed.customers);
          setOpen(true);
        })
        .catch((caught: unknown) => {
          if (!cancelled) { setError(messageFor(caught)); toast.showError(caught); }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });

    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, value]);

  async function addCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const input = validation.validate();
    if (!input) return;
    setSaving(true);
    setError(null);
    try {
      const payload = await jsonRequest<unknown>("/api/customers", "POST", input);
      const customer = customerSchema.parse(payload);
      onChange(customer);
      setNewName("");
      setNewPhone("");
      setAdding(false);
      validation.reset();
      setOpen(false);
      toast.show("Customer added");
    } catch (caught) {
      validation.acceptServerError(caught);
      setError(messageFor(caught));
      toast.showError(caught);
    } finally {
      setSaving(false);
    }
  }

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-token border border-border bg-bg/60 px-4 py-3">
        <div>
          <p className="font-medium">{value.name}</p>
          <p className="mt-1 text-sm text-muted">{value.phone}</p>
        </div>
        <Button variant="secondary" type="button" disabled={disabled} onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="relative">
      <form {...searchValidation.formProps} onSubmit={(event) => { event.preventDefault(); searchValidation.validate(); }}><SearchField
          {...searchValidation.field("q")}
          id="customer-search"
          label="Search name or phone"
          placeholder="Start typing…"
          autoComplete="off"
          disabled={disabled}
          value={query}
          onFocus={() => setOpen(Boolean(results.length))}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        /></form>

      {open ? (
        <div className="absolute z-10 mt-2 w-full rounded-token border border-rule bg-surface p-2">
          {loading ? <p className="px-3 py-3 text-sm text-muted">Searching…</p> : null}
          {!loading && results.length === 0 && query.trim() ? <p className="px-3 py-3 text-sm text-muted">No matching customers.</p> : null}
          {results.map((customer) => <ListRow key={customer.id} title={customer.name} subtitle={customer.phone} onClick={() => { onChange(customer); setOpen(false); }} />)}
          <Button className="mt-2 w-full" variant="secondary" type="button" disabled={saving} onClick={() => { validation.reset(); setError(null); const prefill = customerPrefill(query); setNewName(prefill.name); setNewPhone(prefill.phone); setFocusField(prefill.focus); setAdding(true); }}>Add new customer</Button>
        </div>
      ) : null}

      <BottomSheet open={adding} title="New customer" onClose={() => setAdding(false)}><form {...validation.formProps} className="grid gap-4" onSubmit={(event) => void addCustomer(event)}><Input {...validation.field("name")} id="customer-add-name" label="Name" maxLength={60} required value={newName} onChange={(event) => setNewName(event.target.value)} /><Input {...validation.field("phone")} id="customer-add-phone" label="Phone" phone required inputMode="numeric" maxLength={10} value={newPhone} onChange={(event) => setNewPhone(event.target.value)} />{error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}<Button variant="primary" type="submit" loading={saving}>Add customer</Button></form></BottomSheet>
      {error ? <p className="mt-2 text-sm text-danger" role="alert">{error}</p> : null}
    </div>
  );
}
