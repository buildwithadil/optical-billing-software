import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Invoice } from "../components/Invoice";
import { apiRequest } from "../lib/api";
import { cacheSale, readCachedSale, type SaleResponse } from "../lib/sales";

export function InvoicePage() {
  const { saleId } = useParams();
  const navigate = useNavigate();
  const [sale, setSale] = useState<SaleResponse | null>(() => saleId ? readCachedSale(saleId) : null);
  const [loading, setLoading] = useState(() => !sale);
  const [error, setError] = useState<string | null>(null);
  const [offlineCopy, setOfflineCopy] = useState(false);

  useEffect(() => {
    if (!saleId) return;
    let cancelled = false;
    void apiRequest<SaleResponse>(`/api/sales/${saleId}`)
      .then((response) => {
        if (cancelled) return;
        cacheSale(response);
        setSale(response);
        setOfflineCopy(false);
      })
      .catch(() => {
        if (cancelled) return;
        const cached = readCachedSale(saleId);
        if (cached) {
          setSale(cached);
          setOfflineCopy(true);
        } else {
          setError("This invoice has not been loaded on this device yet.");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [saleId]);

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-sm text-muted">Loading invoice…</main>;
  if (error || !sale) return <main className="flex min-h-screen items-center justify-center bg-bg px-5"><section className="max-w-md rounded-token border border-danger/30 bg-surface p-7 text-center"><p className="text-sm text-danger">{error ?? "Invoice not found"}</p><button className="mt-5 min-h-11 rounded-token border border-border px-4 text-sm font-medium" type="button" onClick={() => navigate(-1)}>Go back</button></section></main>;

  return <>
    {offlineCopy ? <div className="no-print fixed left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-border bg-surface px-4 py-2 text-xs font-medium text-muted shadow-soft">Offline copy · values are from the saved sale snapshot</div> : null}
    <Invoice sale={sale} onBack={() => navigate(-1)} onNewSale={() => navigate("/sale/new")} />
  </>;
}
