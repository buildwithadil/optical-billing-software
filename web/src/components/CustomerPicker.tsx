import { useEffect, useState, type FormEvent } from "react";
import { customerListResponseSchema, customerSchema, type Customer } from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";

interface CustomerPickerProps {
  value: Customer | null;
  onChange: (customer: Customer | null) => void;
  disabled?: boolean;
}

function messageFor(error: unknown): string {
  return error instanceof ApiError ? error.message : "Unable to search customers";
}

export function CustomerPicker({ value, onChange, disabled = false }: CustomerPickerProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || value) {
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
          if (!cancelled) setError(messageFor(caught));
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
    setLoading(true);
    setError(null);
    try {
      const payload = await jsonRequest<unknown>("/api/customers", "POST", { name: newName, phone: newPhone });
      const customer = customerSchema.parse(payload);
      onChange(customer);
      setNewName("");
      setNewPhone("");
      setAdding(false);
      setOpen(false);
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setLoading(false);
    }
  }

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-token border border-border bg-bg/60 px-4 py-3">
        <div>
          <p className="font-medium">{value.name}</p>
          <p className="mt-1 text-sm text-muted">{value.phone}</p>
        </div>
        <button className="min-h-11 rounded-token border border-border px-3 text-sm font-medium hover:bg-surface" type="button" disabled={disabled} onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <label className="block text-sm font-medium" htmlFor="customer-search">
        Search name or phone
        <input
          id="customer-search"
          className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text"
          placeholder="Start typing…"
          autoComplete="off"
          disabled={disabled}
          value={query}
          onFocus={() => setOpen(Boolean(results.length))}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        />
      </label>

      {open ? (
        <div className="absolute z-10 mt-2 w-full rounded-token border border-border bg-surface p-2 shadow-soft">
          {loading ? <p className="px-3 py-3 text-sm text-muted">Searching…</p> : null}
          {!loading && results.length === 0 && query.trim() ? <p className="px-3 py-3 text-sm text-muted">No matching customers.</p> : null}
          {results.map((customer) => (
            <button key={customer.id} className="block min-h-11 w-full rounded-token px-3 py-2 text-left hover:bg-bg" type="button" onClick={() => { onChange(customer); setOpen(false); }}>
              <span className="block text-sm font-medium">{customer.name}</span>
              <span className="block text-xs text-muted">{customer.phone}</span>
            </button>
          ))}
          <button className="mt-1 min-h-11 w-full rounded-token border border-dashed border-border px-3 py-2 text-left text-sm font-medium text-accent hover:bg-accent/10" type="button" onClick={() => setAdding(true)}>
            + Add new customer
          </button>
        </div>
      ) : null}

      {adding ? (
        <div className="mt-4 rounded-token border border-border bg-bg/60 p-4">
          <div className="flex items-center justify-between gap-3"><p className="font-medium">New customer</p><button className="text-sm text-muted underline" type="button" onClick={() => setAdding(false)}>Cancel</button></div>
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void addCustomer(event)}>
            <label className="text-sm font-medium">Name<input className="mt-2 h-11 w-full rounded-token border border-border bg-surface px-3" required value={newName} onChange={(event) => setNewName(event.target.value)} /></label>
            <label className="text-sm font-medium">Phone<input className="mt-2 h-11 w-full rounded-token border border-border bg-surface px-3" required inputMode="tel" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} /></label>
            <button className="min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast sm:col-span-2" type="submit" disabled={loading}>{loading ? "Adding…" : "Add customer"}</button>
          </form>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-sm text-danger" role="alert">{error}</p> : null}
    </div>
  );
}
