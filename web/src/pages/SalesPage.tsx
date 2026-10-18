import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ApiError, apiRequest } from "../lib/api";
import { Badge, Button, EmptyState, Input, MoneyText, Page, SearchField, SegmentedControl, Skeleton } from "../components/ui";
import { saleListQuerySchema } from "../../../shared/schemas";
import { useSchemaForm } from "../hooks/useSchemaForm";

interface SaleRow {
  id: string;
  invoice_no: string;
  customer_name: string;
  customer_phone: string;
  total_paise: number;
  balance_paise: number;
  payment_status: "Paid" | "Due" | "Cancelled";
  created_at: string;
}
interface SalesResponse { sales: SaleRow[]; next_cursor: string | null; }

export function SalesPage() {
  const { shops, activeShopId } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "Due" | "Paid">("all");
  const [date, setDate] = useState("");
  const activeShop = shops.find((shop) => shop.id === activeShopId);
  const searchQuery = query.trim().length >= 2 ? query.trim() : "";
  const validation = useSchemaForm(saleListQuerySchema, { shop: activeShopId ?? undefined, q: searchQuery, from: date || undefined, to: date || undefined });

  return (
    <Page width="list" className="py-8 sm:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="font-display text-3xl font-bold">Sales</h1><p className="mt-1 text-sm text-muted">{activeShop?.name ?? ""}</p></div>
        <div className="flex items-center gap-4"><Link className="text-sm underline" to="/reports">Reports</Link><Button variant="primary" type="button" disabled={!activeShop} onClick={() => navigate("/sale/new")}>New sale</Button></div>
      </header>
      {!activeShop ? <EmptyState title="No shop available" description="An active assigned shop is required to view sales." /> : <>
        <form {...validation.formProps} className="mt-8 grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]" onSubmit={(event) => { event.preventDefault(); validation.validate(); }}>
          <SearchField {...validation.field("q")} label="Search sales" placeholder="Name, phone or invoice no" value={query} onChange={(event) => setQuery(event.target.value)} />
          <Input {...validation.field("from")} label="Date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </form>
        <SegmentedControl className="mt-5 max-w-md" label="Payment status" value={status} options={[{ value: "all", label: "All" }, { value: "Due", label: "Due" }, { value: "Paid", label: "Paid" }]} onChange={setStatus} />
        {validation.valid ? <SalesList key={JSON.stringify([activeShopId, searchQuery, status, date])} shopId={activeShop.id} query={searchQuery} status={status} date={date} /> : null}
      </>}
    </Page>
  );
}

function SalesList({ shopId, query, status, date }: { shopId: string; query: string; status: "all" | "Due" | "Paid"; date: string }) {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (!saleListQuerySchema.safeParse({ shop: shopId, q: query, from: date || undefined, to: date || undefined, cursor: cursor ?? undefined, limit: "25" }).success) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ shop: shopId, limit: "25" });
      if (query) params.set("q", query);
       if (date) { params.set("from", date); params.set("to", date); }
      if (cursor) params.set("cursor", cursor);
      void apiRequest<SalesResponse>(`/api/sales?${params}`, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted) return;
           const filtered = status === "all" ? response.sales : response.sales.filter((sale) => sale.payment_status === status);
           setSales((current) => cursor ? [...current, ...filtered] : filtered);
          setNextCursor(response.next_cursor);
        })
        .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof ApiError ? caught.message : "Sales could not be loaded."); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, query && !cursor ? 300 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [shopId, query, status, date, cursor, retryKey]);

  return <section className="mt-6" aria-label="Sales list" aria-busy={loading}>
    {!loading && !error && sales.length > 0 ? <div className="border-y border-rule"><div className="hidden grid-cols-[1.1fr_1.3fr_1fr_1fr_1fr_100px] gap-4 border-b border-rule px-4 py-3 text-xs font-medium text-muted md:grid"><span>Invoice</span><span>Customer</span><span>Date</span><span>Total</span><span>Balance</span><span>Status</span></div>{sales.map((sale) => <Link className="grid min-h-16 grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-rule px-1 py-3 last:border-b-0 hover:bg-surface md:grid-cols-[1.1fr_1.3fr_1fr_1fr_1fr_100px] md:px-4" key={sale.id} to={`/sales/${sale.id}`}><span className="font-medium">{sale.invoice_no}</span><span className="min-w-0 truncate text-sm md:text-base">{sale.customer_name}<span className="block text-xs text-muted md:hidden">{sale.customer_phone} · {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(sale.created_at))}</span></span><span className="hidden text-sm md:block">{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(sale.created_at))}</span><span className="text-right"><MoneyText paise={sale.total_paise} /><span className="block text-xs text-muted md:hidden">Balance {formatBalance(sale)}</span></span><span className="hidden md:block">{formatBalance(sale)}</span><span className="justify-self-end"><Badge variant={sale.payment_status === "Paid" ? "paid" : sale.payment_status === "Due" ? "due" : "cancelled"}>{sale.payment_status}</Badge></span></Link>)}</div> : null}
    {loading ? <div className="space-y-1">{[1, 2, 3].map((item) => <Skeleton className="h-16" key={item} />)}</div> : null}
    {error ? <div className="mt-4 rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert"><p>{error}</p><Button className="mt-3" type="button" onClick={() => setRetryKey((value) => value + 1)}>Try again</Button></div> : null}
    {!loading && !error && sales.length === 0 ? <EmptyState title={query || status ? "No matching sales" : "No sales yet"} description={query || status ? "Try another search or status." : "Saved invoices for this shop will appear here."} /> : null}
    {!loading && !error && nextCursor ? <Button className="mt-6 w-full" type="button" onClick={() => { setLoading(true); setCursor(nextCursor); }}>Load more sales</Button> : null}
  </section>;
}

function formatBalance(sale: SaleRow): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(sale.balance_paise / 100);
}
