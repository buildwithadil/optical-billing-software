import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { customerCreateSchema, customerListResponseSchema, type Customer } from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Unable to load customers. Please try again.";
}

export function CustomersPage() {
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void apiRequest<unknown>(`/api/customers?q=${encodeURIComponent(query.trim())}&limit=25`)
        .then((payload) => {
          if (!cancelled) setCustomers(customerListResponseSchema.parse(payload).customers);
        })
        .catch((caught: unknown) => {
          if (!cancelled) setError(errorText(caught));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });

    }, query ? 250 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  async function addCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const input = customerCreateSchema.parse({ name: newName, phone: newPhone });
      const customer = await jsonRequest<Customer>("/api/customers", "POST", input);
      setCustomers((current) => [customer, ...current]);
      setNewName("");
      setNewPhone("");
      setAdding(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Shared records</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Customers</h1><p className="mt-2 text-sm leading-6 text-muted">Search by name or phone. Families can share one phone number.</p></div>
        <button className="min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast" type="button" onClick={() => setAdding((current) => !current)}>{adding ? "Close" : "Add customer"}</button>
      </div>

      {adding ? <form className="mt-8 rounded-token border border-border bg-surface p-5 shadow-soft" onSubmit={(event) => void addCustomer(event)}><h2 className="font-medium">New customer</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Name<input className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4" autoFocus required value={newName} onChange={(event) => setNewName(event.target.value)} /></label><label className="text-sm font-medium">Phone<input className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4" required inputMode="tel" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} /></label></div><button className="mt-5 min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast" type="submit" disabled={saving}>{saving ? "Adding…" : "Add customer"}</button></form> : null}

      <label className="mt-8 block text-sm font-medium" htmlFor="customer-list-search">Search customers<input id="customer-list-search" className="mt-2 h-12 w-full rounded-token border border-border bg-surface px-4 shadow-sm" placeholder="Name or phone" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {error ? <div className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-5 text-sm text-danger" role="alert"><p>{error}</p><button className="mt-3 underline" type="button" onClick={() => setQuery((current) => current)}>Try again</button></div> : null}
      {loading ? <div className="mt-6 rounded-token border border-border bg-surface p-6 text-sm text-muted" aria-live="polite">Loading customers…</div> : null}
      {!loading && !error && customers.length === 0 ? <div className="mt-6 rounded-token border border-dashed border-border p-8 text-center"><p className="font-medium">{query ? "No customers found" : "No customers yet"}</p><p className="mt-2 text-sm text-muted">Add a customer with only their name and phone.</p></div> : null}
      {!loading && !error && customers.length > 0 ? <div className="mt-6 space-y-3">{customers.map((customer) => <Link key={customer.id} className="block rounded-token border border-border bg-surface p-5 shadow-sm transition hover:border-accent hover:shadow-soft" to={`/customers/${customer.id}`}><div className="flex items-center justify-between gap-4"><div><p className="font-medium">{customer.name}</p><p className="mt-1 text-sm text-muted">{customer.phone}</p></div><span className="text-sm text-muted">View history →</span></div></Link>)}</div> : null}
    </main>
  );
}
