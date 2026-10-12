import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { customerCreateSchema, customerListResponseSchema, type Customer } from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { Button, EmptyState, Input, ListRow, SearchField, Skeleton } from "../components/ui";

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
        <Button variant="primary" type="button" onClick={() => setAdding((current) => !current)}>{adding ? "Close" : "Add customer"}</Button>
      </div>

      {adding ? <form className="mt-8 rounded-token border border-rule bg-surface p-5" onSubmit={(event) => void addCustomer(event)}><h2 className="font-display text-lg font-bold">New customer</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><Input label="Name" autoFocus required value={newName} onChange={(event) => setNewName(event.target.value)} /><Input label="Phone" required inputMode="tel" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} /></div><Button className="mt-5" variant="primary" type="submit" loading={saving}>Add customer</Button></form> : null}

      <div className="mt-8"><SearchField id="customer-list-search" label="Search customers" placeholder="Name or phone" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {error ? <div className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-5 text-sm text-danger" role="alert"><p>{error}</p><Button className="mt-3 px-0 underline" size="inline" variant="link" type="button" onClick={() => setQuery((current) => current)}>Try again</Button></div> : null}
      {loading ? <div className="mt-6 space-y-1" aria-live="polite">{[1, 2, 3, 4].map((item) => <Skeleton className="h-16" key={item} />)}</div> : null}
      {!loading && !error && customers.length === 0 ? <div className="mt-6"><EmptyState title={query ? "No customers found" : "No customers yet"} description="Add a customer with only their name and phone." /></div> : null}
      {!loading && !error && customers.length > 0 ? <div className="mt-6">{customers.map((customer) => <ListRow key={customer.id} href={`/customers/${customer.id}`} title={customer.name} subtitle={customer.phone} value="View history" />)}</div> : null}
    </main>
  );
}
