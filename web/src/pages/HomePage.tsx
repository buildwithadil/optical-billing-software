import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useTheme } from "../theme/ThemeProvider";
import { formatINR } from "../../../shared/money";
import { apiRequest } from "../lib/api";

interface DueRow {
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  due_paise: number;
  sale_count: number;
}

export function HomePage() {
  const { theme } = useTheme();
  const { user, shops } = useAuth();
  const [dues, setDues] = useState<DueRow[]>([]);
  const [duesLoading, setDuesLoading] = useState(true);
  const [duesError, setDuesError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<{ dues: DueRow[] }>("/api/reports/dues")
      .then((response) => { if (!cancelled) setDues(response.dues); })
      .catch(() => { if (!cancelled) setDuesError("Dues could not be loaded."); })
      .finally(() => { if (!cancelled) setDuesLoading(false); });
    return () => { cancelled = true; };
  }, [shops]);

  if (!user) return null;

  return (
    <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
      <section className="rounded-token border border-border bg-surface/90 p-7 shadow-soft sm:p-10">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Signed in</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Good to see you, {user.name}.</h1>
        <p className="mt-4 text-sm leading-6 text-muted">
          Your operational workspace is ready. Start a sale, collect advances, and keep customer balances visible.
        </p>

        <dl className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-token border border-border bg-bg/70 p-4">
            <dt className="text-xs uppercase tracking-[0.14em] text-muted">Role</dt>
            <dd className="mt-2 font-medium capitalize">{user.role}</dd>
          </div>
          <div className="rounded-token border border-border bg-bg/70 p-4">
            <dt className="text-xs uppercase tracking-[0.14em] text-muted">Accessible shops</dt>
            <dd className="mt-2 font-medium">{shops.length}</dd>
          </div>
        </dl>

        <section className="mt-8 rounded-token border border-border bg-bg/70 p-5"><div className="flex items-center justify-between gap-4"><div><h2 className="text-lg font-semibold">Dues</h2><p className="mt-1 text-sm text-muted">Customers with an outstanding balance across accessible shops</p></div><span className="rounded-full bg-amber-500/10 px-3 py-1 text-sm font-semibold text-amber-700 dark:text-amber-300">{dues.length}</span></div>{duesLoading ? <p className="mt-5 text-sm text-muted">Loading dues…</p> : duesError ? <p className="mt-5 text-sm text-danger">{duesError}</p> : dues.length === 0 ? <p className="mt-5 text-sm text-muted">No outstanding dues.</p> : <div className="mt-4 divide-y divide-border">{dues.map((due) => <Link className="flex items-center justify-between gap-4 py-3 hover:text-accent" key={due.customer_id} to={`/customers/${due.customer_id}`}><span><span className="block font-medium">{due.customer_name}</span><span className="text-xs text-muted">{due.customer_phone} · {due.sale_count} sale{due.sale_count === 1 ? "" : "s"}</span></span><span className="font-semibold">{formatINR(due.due_paise)}</span></Link>)}</div>}</section>

        {user.role === "admin" ? (
          <Link className="mt-8 inline-flex h-11 items-center rounded-token border border-border px-5 font-medium hover:bg-bg" to="/admin-check">
            Open admin permission check
          </Link>
        ) : null}
        <Link className="mt-8 ml-2 inline-flex h-11 items-center rounded-token bg-accent px-5 font-medium text-accent-contrast" to="/customers">
          Customers
        </Link>
        <Link className="mt-8 ml-2 inline-flex h-11 items-center rounded-token bg-accent px-5 font-medium text-accent-contrast" to="/sale/new">
          New sale
        </Link>
      </section>
    </main>
  );
}
