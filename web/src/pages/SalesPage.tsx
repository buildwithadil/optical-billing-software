import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ApiError, apiRequest } from "../lib/api";
import { Badge, Button, EmptyState, ListRow, MoneyText, SearchField, Select, Skeleton } from "../components/ui";

interface SaleRow {
  id: string;
  invoice_no: string;
  customer_name: string;
  customer_phone: string;
  total_paise: number;
  payment_status: "Paid" | "Due" | "Cancelled";
  created_at: string;
}
interface SalesResponse { sales: SaleRow[]; next_cursor: string | null; }

export function SalesPage() {
  const { shops, activeShopId, setActiveShopId } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const activeShop = shops.find((shop) => shop.id === activeShopId);

  return (
    <main className="mx-auto max-w-[960px] px-5 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-sm text-muted">{activeShop?.name ?? "Operations"}</p><h1 className="mt-1 font-display text-3xl font-bold">Sales</h1><p className="mt-2 text-sm text-muted">Invoices for the active shop, newest first.</p></div>
        <div className="flex items-center gap-4"><Link className="text-sm underline" to="/reports">Reports</Link><Button variant="primary" type="button" disabled={!activeShop} onClick={() => navigate("/sale/new")}>New sale</Button></div>
      </header>
      {!activeShop ? <EmptyState title="No shop available" description="An active assigned shop is required to view sales." /> : <>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <SearchField label="Search sales" placeholder="Invoice, customer or phone" value={query} maxLength={160} onChange={(event) => setQuery(event.target.value)} />
          <Select label="Status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All sales</option><option value="active">Active</option><option value="cancelled">Cancelled</option></Select>
          {shops.length > 1 ? <Select label="Change shop" value={activeShopId ?? ""} onChange={(event) => setActiveShopId(event.target.value)}>{shops.map((shop) => <option value={shop.id} key={shop.id}>{shop.name}</option>)}</Select> : null}
        </div>
        <SalesList key={JSON.stringify([activeShopId, query.trim(), status])} shopId={activeShop.id} query={query.trim()} status={status} />
      </>}
    </main>
  );
}

function SalesList({ shopId, query, status }: { shopId: string; query: string; status: string }) {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ shop: shopId, limit: "25" });
      if (query) params.set("q", query);
      if (status) params.set("status", status);
      if (cursor) params.set("cursor", cursor);
      void apiRequest<SalesResponse>(`/api/sales?${params}`, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted) return;
          setSales((current) => cursor ? [...current, ...response.sales] : response.sales);
          setNextCursor(response.next_cursor);
        })
        .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof ApiError ? caught.message : "Sales could not be loaded."); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, query && !cursor ? 250 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [shopId, query, status, cursor, retryKey]);

  return <section className="mt-6" aria-label="Sales list" aria-busy={loading}>
    {sales.map((sale) => <ListRow key={sale.id} href={`/sales/${sale.id}`} title={sale.customer_name} subtitle={`${sale.invoice_no} · ${sale.customer_phone} · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(sale.created_at))}`} value={<><MoneyText paise={sale.total_paise} /><Badge variant={sale.payment_status === "Paid" ? "paid" : sale.payment_status === "Due" ? "due" : "cancelled"}>{sale.payment_status}</Badge></>} />)}
    {loading ? <div className="space-y-1">{[1, 2, 3].map((item) => <Skeleton className="h-16" key={item} />)}</div> : null}
    {error ? <div className="mt-4 rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert"><p>{error}</p><Button className="mt-3" type="button" onClick={() => setRetryKey((value) => value + 1)}>Try again</Button></div> : null}
    {!loading && !error && sales.length === 0 ? <EmptyState title={query || status ? "No matching sales" : "No sales yet"} description={query || status ? "Try another search or status." : "Saved invoices for this shop will appear here."} /> : null}
    {!loading && !error && nextCursor ? <Button className="mt-6 w-full" type="button" onClick={() => { setLoading(true); setCursor(nextCursor); }}>Load more sales</Button> : null}
  </section>;
}
