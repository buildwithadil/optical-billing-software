import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { customerCreateSchema, customerListResponseSchema, type Customer } from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { customerPrefill, type CustomerFormField } from "../lib/customerPrefill";
import { Button, EmptyState, Input, ListRow, Page, SearchField, Skeleton } from "../components/ui";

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
  const [focusField, setFocusField] = useState<CustomerFormField>("name");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!adding) return;
    const timer = window.setTimeout(() => document.getElementById(`customer-page-add-${focusField}`)?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [adding, focusField]);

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

  function openAddCustomer(): void {
    const prefill = customerPrefill(query);
    setNewName(prefill.name);
    setNewPhone(prefill.phone);
    setFocusField(prefill.focus);
    setAdding(true);
  }

  return (
    <Page width="list" className="py-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-3xl font-bold tracking-tight">Customers</h1>
        <Button variant="primary" type="button" onClick={() => { if (adding) setAdding(false); else openAddCustomer(); }}>{adding ? "Close" : "Add customer"}</Button>
      </div>

      {adding ? <form className="mt-8 rounded-token border border-rule bg-surface p-5" onSubmit={(event) => void addCustomer(event)}><h2 className="font-display text-lg font-bold">New customer</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><Input id="customer-page-add-name" label="Name" required value={newName} onChange={(event) => setNewName(event.target.value)} /><Input id="customer-page-add-phone" label="Phone" required inputMode="tel" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} /></div><Button className="mt-5" variant="primary" type="submit" loading={saving}>Add customer</Button></form> : null}

      <div className="mt-8"><SearchField id="customer-list-search" label="Search customers" placeholder="Name or phone" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {error ? <div className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-5 text-sm text-danger" role="alert"><p>{error}</p><Button className="mt-3 px-0 underline" size="inline" variant="link" type="button" onClick={() => setQuery((current) => current)}>Try again</Button></div> : null}
      {loading ? <div className="mt-6 space-y-1" aria-live="polite">{[1, 2, 3, 4].map((item) => <Skeleton className="h-16" key={item} />)}</div> : null}
      {!loading && !error && customers.length === 0 ? <div className="mt-6"><EmptyState title={query ? "No customers found" : "No customers yet"} description="Add a customer with only their name and phone." /></div> : null}
       {!loading && !error && customers.length > 0 ? <div className="mt-6">{customers.map((customer) => <ListRow key={customer.id} href={`/customers/${customer.id}`} title={customer.name} subtitle={customer.phone} />)}</div> : null}
    </Page>
  );
}
