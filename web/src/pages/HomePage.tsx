import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { ApiError, apiRequest } from "../lib/api";
import { Badge, Button, EmptyState, ListRow, MoneyText, Page, SearchField, Skeleton } from "../components/ui";
import { saleListQuerySchema } from "../../../shared/schemas";
import { useSchemaForm } from "../hooks/useSchemaForm";

interface DueRow { customer_id: string; customer_name: string; customer_phone: string; due_paise: number; sale_count: number; }
interface SaleRow { id: string; invoice_no: string; customer_name: string; customer_phone: string; total_paise: number; payment_status: "Paid" | "Due" | "Cancelled"; created_at: string; }
interface TodayResponse { total_paise: number; }

function displayDate(value: Date): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(value);
}

export function HomePage() {
  const { activeShopId } = useAuth();
  return <ShopHome key={activeShopId ?? "no-shop"} />;
}

function ShopHome() {
  const { user, shops, activeShopId } = useAuth();
  const navigate = useNavigate();
  const [dues, setDues] = useState<DueRow[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [billedToday, setBilledToday] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const activeShop = shops.find((shop) => shop.id === activeShopId);
  const searchQuery = debouncedQuery.trim().length >= 2 ? debouncedQuery.trim() : "";
  const validation = useSchemaForm(saleListQuerySchema, { q: searchQuery });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(Boolean(activeShopId));
    setError(null);
    setDues([]);
    setSales([]);
    setBilledToday(0);
    if (!activeShopId) return () => controller.abort();

    const params = new URLSearchParams({ shop: activeShopId });
    const salesParams = new URLSearchParams({ shop: activeShopId, match: "name_invoice", limit: "8" });
    if (searchQuery) salesParams.set("q", searchQuery);
    const init = { signal: controller.signal };
    void Promise.all([
      apiRequest<{ dues: DueRow[] }>(`/api/reports/dues?${params}`, init),
      apiRequest<{ sales: SaleRow[] }>(`/api/sales?${salesParams}`, init),
      apiRequest<TodayResponse>(`/api/reports/today?${params}`, init)
    ]).then(([dueResponse, salesResponse, reportResponse]) => {
      if (controller.signal.aborted) return;
      setDues(dueResponse.dues);
      setSales(salesResponse.sales);
      setBilledToday(reportResponse.total_paise);
    }).catch((caught: unknown) => {
      if (!controller.signal.aborted) setError(caught instanceof ApiError ? caught.message : "Home data could not be loaded.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [activeShopId, retryKey, searchQuery]);
  const totalDue = dues.reduce((sum, due) => sum + due.due_paise, 0);
  if (!user) return null;

  return (
    <Page width="list" className="py-8 sm:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-sm text-muted">{displayDate(new Date())}</p><h1 className="mt-1 font-display text-3xl font-bold">{activeShop?.name ?? "Billing workspace"}</h1></div>
      </header>
      {!activeShop ? <EmptyState title="No shop available" description={user.role === "admin" ? "Add or activate a shop in Settings to start billing." : "Ask an admin to assign you an active shop."} /> : <>
        <Button className="mt-8 min-h-14 w-full" variant="primary" type="button" icon={<ArrowRight className="size-5" />} onClick={() => navigate("/sale/new")}>New sale</Button>
        <section className="mt-8 grid gap-3 sm:grid-cols-2" aria-busy={loading}>
          <div className="rounded-token border border-rule bg-surface p-4">
            <p className="text-[13px] text-muted">Billed today</p>
            {loading ? <Skeleton className="mt-2 h-9" /> : <p className="mt-2 font-display text-3xl font-bold">{error ? "—" : <MoneyText paise={billedToday} />}</p>}
            <p className="mt-1 text-sm text-muted">Billed today at {activeShop.name} · IST</p>
          </div>
          <a className="rounded-token border border-rule bg-surface p-4" href="#dues">
            <p className="text-[13px] text-muted">Dues</p>
            {loading ? <Skeleton className="mt-2 h-9" /> : <p className="mt-2 font-display text-3xl font-bold">{error ? "—" : <MoneyText paise={totalDue} />}</p>}
            <p className="mt-1 text-sm text-muted">{loading || error ? "Outstanding balances" : `${dues.length} customer${dues.length === 1 ? "" : "s"} with a balance`}</p>
          </a>
        </section>
        <div className="mt-4 flex gap-6 text-sm"><Link className="underline" to="/sales">View all sales</Link><Link className="underline" to="/reports">Reports</Link></div>
        {error ? <section className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert"><p>{error}</p><Button className="mt-3" type="button" onClick={() => setRetryKey((value) => value + 1)}>Try again</Button></section> : null}
        <section className="mt-10">
          <h2 className="font-display text-xl font-bold">Recent sales</h2>
          <p className="mt-1 text-sm text-muted">The latest eight sales at {activeShop.name}.</p>
           <form {...validation.formProps} className="mt-4" onSubmit={(event) => { event.preventDefault(); validation.validate(); }}><SearchField {...validation.field("q")} label="Search recent sales" placeholder="Customer or invoice no" value={query} onChange={(event) => setQuery(event.target.value)} /></form>
           {loading ? <div className="mt-4 space-y-1">{[1, 2, 3].map((item) => <Skeleton className="h-16" key={item} />)}</div> : !error && (sales.length === 0 ? <EmptyState title={query ? "No matching recent sales" : "No recent sales"} description={query ? "Try a different search or open all sales." : "Saved sales will appear here."} /> : <div className="mt-4">{sales.map((sale) => <ListRow key={sale.id} href={`/sales/${sale.id}`} title={sale.customer_name} subtitle={`${sale.invoice_no} · ${displayDate(new Date(sale.created_at))}`} value={<><MoneyText paise={sale.total_paise} /><Badge variant={sale.payment_status === "Paid" ? "paid" : sale.payment_status === "Due" ? "due" : "cancelled"}>{sale.payment_status}</Badge></>} />)}</div>)}
        </section>
        <section className="mt-10 scroll-mt-6" id="dues">
          <h2 className="font-display text-xl font-bold">Dues</h2>
          <p className="mt-1 text-sm text-muted">Outstanding balances at {activeShop.name}.</p>
          {loading ? <Skeleton className="mt-4 h-16" /> : !error && (dues.length === 0 ? <EmptyState title="No balances due" description="Outstanding customer balances will appear here." /> : <div className="mt-4">{dues.map((due) => <ListRow key={due.customer_id} href={`/customers/${due.customer_id}`} title={due.customer_name} subtitle={`${due.customer_phone} · ${due.sale_count} sale${due.sale_count === 1 ? "" : "s"}`} value={<MoneyText paise={due.due_paise} />} />)}</div>)}
        </section>
      </>}
    </Page>
  );
}
