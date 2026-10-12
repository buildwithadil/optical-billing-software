import { useEffect, useMemo, useState } from "react";
import { formatINR } from "../../../shared/money";
import type { PublicShop } from "../../../shared/schemas";
import { ApiError, apiRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";

interface ReportRow {
  shop_id: string;
  shop_name: string;
  sale_count: number;
  total_billed_paise: number;
  cash_received_paise: number;
  upi_received_paise: number;
  refunds_paise: number;
  dues_collected_paise: number;
  balance_due_paise: number;
}
interface ReportResponse { from: string; to: string; shops: ReportRow[]; totals: Omit<ReportRow, "shop_id" | "shop_name">; }

function todayIst(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function errorText(error: unknown): string { return error instanceof ApiError ? error.message : "Reports could not be loaded."; }

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-token border border-border bg-bg/50 p-4"><p className="text-xs uppercase tracking-[0.12em] text-muted">{label}</p><p className="mt-2 text-xl font-semibold">{formatINR(value)}</p></div>;
}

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
    const params = new URLSearchParams({ from, to });
    if (shopId) params.set("shop", shopId);
    try { setReport(await apiRequest<ReportResponse>(`/api/reports/day?${params.toString()}`)); }
    catch (caught) { setError(errorText(caught)); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  return <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Operations</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Reports</h1><p className="mt-2 text-sm text-muted">Recorded sales and payment ledger totals. Refunds are shown separately.</p></div><span className="rounded-full bg-bg px-3 py-2 text-xs font-medium text-muted">{user?.role === "admin" ? "All accessible shops" : "Assigned shops"}</span></div>
    <form className="mt-8 grid gap-4 rounded-token border border-border bg-surface p-5 shadow-soft sm:grid-cols-4" onSubmit={(event) => { event.preventDefault(); void load(); }}><label className="text-sm font-medium">From<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label className="text-sm font-medium">To<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><label className="text-sm font-medium">Shop<select className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3" value={shopId} onChange={(event) => setShopId(event.target.value)}><option value="">All shops</option>{accessibleShops.map((shop) => <option value={shop.id} key={shop.id}>{shop.name}</option>)}</select></label><button className="min-h-11 self-end rounded-token bg-accent px-4 font-medium text-accent-contrast disabled:opacity-60" type="submit" disabled={loading}>Run report</button></form>
    {error ? <section className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-5 text-sm text-danger" role="alert"><p>{error}</p><button className="mt-3 underline" type="button" onClick={() => void load()}>Try again</button></section> : null}
    {loading ? <div className="mt-6 grid gap-4 sm:grid-cols-3" aria-label="Loading report" aria-busy="true">{[1, 2, 3, 4, 5, 6].map((item) => <div className="skeleton h-24 rounded-token" key={item} />)}</div> : null}
    {!loading && report ? <><section className="mt-6 grid gap-4 sm:grid-cols-3"><Metric label="Total billed" value={report.totals.total_billed_paise} /><Metric label="Cash received" value={report.totals.cash_received_paise} /><Metric label="UPI received" value={report.totals.upi_received_paise} /><Metric label="Refunds" value={report.totals.refunds_paise} /><Metric label="Dues collected" value={report.totals.dues_collected_paise} /><Metric label="Balance due" value={report.totals.balance_due_paise} /></section><section className="mt-8 rounded-token border border-border bg-surface p-6 shadow-soft"><div className="flex items-center justify-between gap-4"><div><h2 className="text-lg font-semibold">By shop</h2><p className="mt-1 text-sm text-muted">{report.totals.sale_count} sale{report.totals.sale_count === 1 ? "" : "s"} from {report.from} to {report.to}</p></div></div>{report.shops.length === 0 ? <div className="mt-5 rounded-token border border-dashed border-border p-8 text-center text-sm text-muted">No sales recorded for this period.</div> : <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-border text-xs uppercase tracking-[0.08em] text-muted"><tr><th className="py-3">Shop</th><th className="py-3 text-right">Sales</th><th className="py-3 text-right">Billed</th><th className="py-3 text-right">Cash</th><th className="py-3 text-right">UPI</th><th className="py-3 text-right">Refunds</th><th className="py-3 text-right">Dues collected</th></tr></thead><tbody className="divide-y divide-border">{report.shops.map((row) => <tr key={row.shop_id}><td className="py-4 font-medium">{row.shop_name}</td><td className="py-4 text-right">{row.sale_count}</td><td className="py-4 text-right">{formatINR(row.total_billed_paise)}</td><td className="py-4 text-right">{formatINR(row.cash_received_paise)}</td><td className="py-4 text-right">{formatINR(row.upi_received_paise)}</td><td className="py-4 text-right">{formatINR(row.refunds_paise)}</td><td className="py-4 text-right">{formatINR(row.dues_collected_paise)}</td></tr>)}</tbody></table></div>}</section></> : null}
  </main>;
}
