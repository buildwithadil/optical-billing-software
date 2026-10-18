import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatINR } from "../../../shared/money";
import { ApiError, apiRequest } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import { Button, EmptyState, Input, ListRow, MoneyText, Page, Skeleton } from "../components/ui";
import { reportQuerySchema } from "../../../shared/schemas";
import { useSchemaForm } from "../hooks/useSchemaForm";

interface ReportRow { shop_id: string; shop_name: string; sale_count: number; total_billed_paise: number; cash_received_paise: number; upi_received_paise: number; refunds_paise: number; dues_collected_paise: number; balance_due_paise: number; }
interface ReportResponse { from: string; to: string; shops: ReportRow[]; totals: Omit<ReportRow, "shop_id" | "shop_name">; }
function todayIst(): string { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()); }

export function ReportsPage() {
  const { shops, user, activeShopId } = useAuth();
  const [from, setFrom] = useState(todayIst);
  const [to, setTo] = useState(todayIst);
  const [range, setRange] = useState(() => ({ from: todayIst(), to: todayIst(), revision: 0 }));
  const activeShop = shops.find((shop) => shop.id === activeShopId);
  const dayOnly = user?.role === "shopkeeper";
  const validation = useSchemaForm(reportQuerySchema, { shop: activeShopId ?? undefined, from, to: dayOnly ? from : to });
  useEffect(() => { const parsed = reportQuerySchema.safeParse({ shop: activeShopId ?? undefined, from, to: dayOnly ? from : to }); if (parsed.success) setRange((current) => ({ from: parsed.data.from!, to: parsed.data.to!, revision: current.revision + 1 })); }, [from, to, dayOnly, activeShopId]);

  return (
    <Page width="list" className="py-8 sm:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="font-display text-3xl font-bold">Reports</h1><p className="mt-1 text-sm text-muted">{activeShop?.name ?? ""}</p></div>
        <Link className="text-sm underline" to="/sales">View sales</Link>
      </header>
      {!activeShop ? <EmptyState title="No shop available" description="An active assigned shop is required to view reports." /> : <>
        <form {...validation.formProps} className="mt-8 grid gap-4 border-y border-rule py-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); validation.validate(); }}>
          <Input {...validation.field("from")} label={dayOnly ? "Date" : "From"} type="date" required max={dayOnly ? undefined : to || undefined} value={from} onChange={(event) => setFrom(event.target.value)} />
          {!dayOnly ? <Input {...validation.field("to")} label="To" type="date" required min={from || undefined} value={to} onChange={(event) => setTo(event.target.value)} /> : null}
        </form>
        {validation.valid ? <ReportResults key={JSON.stringify([activeShopId, range])} shopId={activeShop.id} from={range.from} to={dayOnly ? range.from : range.to} /> : null}
      </>}
    </Page>
  );
}

function ReportResults({ shopId, from, to }: { shopId: string; from: string; to: string }) {
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setReport(null);
    const params = new URLSearchParams({ shop: shopId, from, to });
    void apiRequest<ReportResponse>(`/api/reports/day?${params}`, { signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) setReport(response); })
      .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof ApiError ? caught.message : "Reports could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [shopId, from, to, retryKey]);

  const metrics = report ? [["Billed", report.totals.total_billed_paise], ["Cash", report.totals.cash_received_paise], ["UPI", report.totals.upi_received_paise], ["Refunds", report.totals.refunds_paise], ["Dues collected", report.totals.dues_collected_paise], ["Balance due", report.totals.balance_due_paise]] as const : [];

  return <>
    {error ? <section className="mt-6 rounded-token border border-danger/30 bg-danger/10 p-5 text-sm text-danger" role="alert"><p>{error}</p><Button className="mt-3" type="button" onClick={() => setRetryKey((value) => value + 1)}>Try again</Button></section> : null}
    {loading ? <div className="mt-6 grid gap-3 sm:grid-cols-3" aria-label="Loading report">{[1, 2, 3, 4, 5, 6].map((item) => <Skeleton className="h-24" key={item} />)}</div> : null}
    {!loading && report ? <>
      <section className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">{metrics.map(([label, value]) => <div className="border border-rule bg-surface p-4" key={label}><p className="text-[13px] text-muted">{label}</p><p className="mt-2 font-display text-2xl font-bold"><MoneyText paise={value} /></p></div>)}</section>
      <section className="mt-10"><h2 className="font-display text-xl font-bold">Shop summary</h2><p className="mt-1 text-sm text-muted">{report.totals.sale_count} sale{report.totals.sale_count === 1 ? "" : "s"} from {report.from} to {report.to}</p>{report.shops.length === 0 ? <EmptyState title="No activity recorded" description="Choose another date or shop." /> : <div className="mt-4">{report.shops.map((row) => <ListRow key={row.shop_id} title={row.shop_name} subtitle={`${row.sale_count} sale${row.sale_count === 1 ? "" : "s"} · Cash ${formatINR(row.cash_received_paise)} · UPI ${formatINR(row.upi_received_paise)}`} value={<MoneyText paise={row.total_billed_paise} />} />)}</div>}</section>
    </> : null}
  </>;
}
