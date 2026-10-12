import { useEffect, useMemo, useState } from "react";
import { formatINR } from "../../../shared/money";
import type { PublicShop } from "../../../shared/schemas";
import { ApiError, apiRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { Button, EmptyState, Input, ListRow, MoneyText, Skeleton } from "../components/ui";

interface ReportRow { shop_id: string; shop_name: string; sale_count: number; total_billed_paise: number; cash_received_paise: number; upi_received_paise: number; refunds_paise: number; dues_collected_paise: number; balance_due_paise: number; }
interface ReportResponse { from: string; to: string; shops: ReportRow[]; totals: Omit<ReportRow, "shop_id" | "shop_name">; }
function todayIst(): string { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()); }

export function ReportsPage() {
  const { shops, user } = useAuth();
  const [shopId, setShopId] = useState("");
  const [from, setFrom] = useState(todayIst);
  const [to, setTo] = useState(todayIst);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const accessibleShops = useMemo<PublicShop[]>(() => shops, [shops]);

  async function load() {
    setLoading(true); setError(null);
    const params = new URLSearchParams({ from, to }); if (shopId) params.set("shop", shopId);
    try { setReport(await apiRequest<ReportResponse>(`/api/reports/day?${params.toString()}`)); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "Reports could not be loaded."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  const metrics = report ? [["Billed", report.totals.total_billed_paise], ["Cash", report.totals.cash_received_paise], ["UPI", report.totals.upi_received_paise], ["Refunds", report.totals.refunds_paise], ["Dues collected", report.totals.dues_collected_paise], ["Balance due", report.totals.balance_due_paise]] as const : [];

  return <main className="mx-auto max-w-[960px] px-5 py-8 sm:px-8 sm:py-12"><header><p className="text-sm text-muted">Operations</p><h1 className="mt-1 font-display text-3xl font-bold">Reports</h1><p className="mt-2 text-sm text-muted">Recorded sales and payment totals.</p></header>
    <form className="mt-8 grid gap-4 rounded-token border border-rule bg-surface p-5 sm:grid-cols-4" onSubmit={(event) => { event.preventDefault(); void load(); }}><Input label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /><Input label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} /><label className="block text-sm font-medium text-fg"><span className="text-[13px] text-muted">Shop</span><select className="mt-2 h-12 w-full rounded-token border border-rule bg-surface px-3 text-base text-fg" value={shopId} onChange={(event) => setShopId(event.target.value)}><option value="">All shops</option>{accessibleShops.map((shop) => <option value={shop.id} key={shop.id}>{shop.name}</option>)}</select></label><Button className="self-end" variant="primary" type="submit" loading={loading}>Run report</Button></form>
    {error ? <section className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-5 text-sm text-danger" role="alert"><p>{error}</p><button className="mt-3 underline" type="button" onClick={() => void load()}>Try again</button></section> : null}
    {loading ? <div className="mt-6 grid gap-3 sm:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((item) => <Skeleton className="h-24" key={item} />)}</div> : null}
    {!loading && report ? <><section className="mt-8 grid gap-3 sm:grid-cols-3">{metrics.map(([label, value]) => <div className="rounded-token border border-rule bg-surface p-4" key={label}><p className="text-[13px] text-muted">{label}</p><p className="mt-2 font-display text-2xl font-bold"><MoneyText paise={value} /></p></div>)}</section><section className="mt-10"><div className="flex items-end justify-between gap-4"><div><h2 className="font-display text-xl font-bold">By shop</h2><p className="mt-1 text-sm text-muted">{report.totals.sale_count} sale{report.totals.sale_count === 1 ? "" : "s"} from {report.from} to {report.to}</p></div><span className="text-sm text-muted">{user?.role === "admin" ? "All accessible shops" : "Assigned shops"}</span></div>{report.shops.length === 0 ? <EmptyState title="No sales recorded" description="Choose another date or shop." /> : <div className="mt-4">{report.shops.map((row) => <ListRow key={row.shop_id} title={row.shop_name} subtitle={`${row.sale_count} sale${row.sale_count === 1 ? "" : "s"} · Cash ${formatINR(row.cash_received_paise)} · UPI ${formatINR(row.upi_received_paise)}`} value={<MoneyText paise={row.total_billed_paise} />} />)}</div>}</section></> : null}
  </main>;
}
