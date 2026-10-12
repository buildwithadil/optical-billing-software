import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { PublicShop } from "../../../shared/schemas";
import { useAuth } from "../auth/AuthContext";
import { apiRequest } from "../lib/api";
import { Badge, Button, EmptyState, ListRow, MoneyText, SearchField, Skeleton } from "../components/ui";

interface DueRow { customer_id: string; customer_name: string; customer_phone: string; due_paise: number; sale_count: number; }
interface SaleRow { id: string; invoice_no: string; customer_name: string; total_paise: number; payment_status: "Paid" | "Due" | "Cancelled"; created_at: string; }

function today(): string { return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date()); }
function badgeFor(status: SaleRow["payment_status"]) { return status === "Paid" ? <Badge variant="paid">Paid</Badge> : status === "Due" ? <Badge variant="due">Due</Badge> : <Badge variant="cancelled">Cancelled</Badge>; }

export function HomePage() {
  const { user, shops } = useAuth();
  const [dues, setDues] = useState<DueRow[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeShop: PublicShop | undefined = shops[0];

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiRequest<{ dues: DueRow[] }>("/api/reports/dues"),
      apiRequest<{ sales: SaleRow[] }>("/api/sales?limit=8")
    ]).then(([dueResponse, salesResponse]) => {
      if (cancelled) return;
      setDues(dueResponse.dues);
      setSales(salesResponse.sales);
    }).catch(() => { if (!cancelled) setError("Home data could not be loaded."); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [shops]);

  const filteredSales = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? sales.filter((sale) => `${sale.invoice_no} ${sale.customer_name}`.toLowerCase().includes(needle)) : sales;
  }, [query, sales]);
  const billedToday = sales.reduce((sum, sale) => sum + sale.total_paise, 0);
  const totalDue = dues.reduce((sum, due) => sum + due.due_paise, 0);
  if (!user) return null;

  return <main className="mx-auto max-w-[960px] px-5 py-8 sm:px-8 sm:py-12">
    <header className="flex items-start justify-between gap-4"><div><p className="text-sm text-muted">{today()}</p><h1 className="mt-1 font-display text-3xl font-bold">{activeShop?.name ?? "Billing workspace"}</h1></div>{shops.length > 1 ? <button className="inline-flex min-h-11 items-center gap-2 rounded-token border border-rule px-3 text-sm font-semibold" type="button">Change shop <ChevronDown className="size-4" /></button> : null}</header>
    <Link className="mt-8 block" to="/sale/new"><Button className="w-full" variant="primary" icon={<ArrowRight className="size-5" />}>New sale</Button></Link>
    <section className="mt-8 grid gap-3 sm:grid-cols-2"><div className="rounded-token border border-rule bg-surface p-4"><p className="text-[13px] text-muted">Today</p><p className="mt-2 font-display text-3xl font-bold"><MoneyText paise={billedToday} /></p><p className="mt-1 text-sm text-muted">Billed across recent sales</p></div><Link className="rounded-token border border-rule bg-surface p-4 hover:bg-surface" to="/reports"><p className="text-[13px] text-muted">Dues</p><p className="mt-2 font-display text-3xl font-bold"><MoneyText paise={totalDue} /></p><p className="mt-1 text-sm text-muted">{dues.length} customer{dues.length === 1 ? "" : "s"} with a balance</p></Link></section>
    {error ? <p className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-4 text-sm text-danger" role="alert">{error}</p> : null}
    <section className="mt-10"><div className="flex items-end justify-between gap-4"><div><h2 className="font-display text-xl font-bold">Recent sales</h2><p className="mt-1 text-sm text-muted">Search by invoice number or customer.</p></div></div><div className="mt-4"><SearchField label="Search recent sales" placeholder="Invoice or customer" value={query} onChange={(event) => setQuery(event.target.value)} /></div>{loading ? <div className="mt-4 space-y-1">{[1, 2, 3].map((item) => <Skeleton className="h-16" key={item} />)}</div> : filteredSales.length === 0 ? <EmptyState title="No recent sales" description="Saved sales will appear here." /> : <div className="mt-4">{filteredSales.map((sale) => <ListRow key={sale.id} href={`/sales/${sale.id}`} title={sale.customer_name} subtitle={`${sale.invoice_no} · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(sale.created_at))}`} value={<><MoneyText paise={sale.total_paise} />{badgeFor(sale.payment_status)}</>} />)}</div>}</section>
  </main>;
}
