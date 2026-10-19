import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Invoice } from "../components/Invoice";
import { apiErrorMessage, ApiError, apiRequest } from "../lib/api";
import { loadBrandLogos } from "../lib/brand-logos";
import { cacheSale, deleteCachedSale, readCachedSale, type SaleResponse } from "../lib/sales";
import { Button, useToast } from "../components/ui";
import { useAuth } from "../auth/AuthContext";
import type { BrandLogo } from "../../../shared/schemas";

export function InvoicePage() {
  const { saleId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const toast = useToast();
  const [sale, setSale] = useState<SaleResponse | null>(null);
  const [loading, setLoading] = useState(() => !sale);
  const [error, setError] = useState<string | null>(null);
  const [brandLogos, setBrandLogos] = useState<BrandLogo[]>([]);
  const fromSaleWizard = Boolean(location.state && typeof location.state === "object" && (location.state as { fromSaleWizard?: unknown }).fromSaleWizard === true);

  useEffect(() => {
    if (!saleId || !user) return;
    let cancelled = false;
    void apiRequest<SaleResponse>(`/api/sales/${saleId}`)
      .then((response) => {
        if (cancelled) return;
        cacheSale(user.id, response);
        setSale(response);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        if (caught instanceof ApiError) {
          if ([401, 403, 404].includes(caught.status)) deleteCachedSale(user.id, saleId);
          setSale(null);
           setError(apiErrorMessage(caught));
        } else {
          const cached = readCachedSale(user.id, saleId);
          if (cached) {
            setSale(cached);
          } else {
             setError("Not found.");
             toast.showError(caught);
          }
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [saleId, user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setBrandLogos([]);
    void loadBrandLogos(user.id, (next) => {
      if (!cancelled) setBrandLogos(next);
    }).catch(() => {
      // The invoice remains usable without a logo list when the device is offline.
    });
    return () => { cancelled = true; };
  }, [user]);

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-sm text-muted">Loading invoice…</main>;
  if (error || !sale) return <main className="flex min-h-screen items-center justify-center bg-bg px-5"><section className="max-w-md rounded-token border border-danger/30 bg-surface p-7 text-center"><p className="text-sm text-danger">{error ?? "Invoice not found"}</p><Button className="mt-5" variant="secondary" size="sm" type="button" onClick={() => { if (fromSaleWizard) navigate("/", { replace: true }); else navigate(-1); }}>Go back</Button></section></main>;

  return <Invoice sale={sale} brandLogos={brandLogos} onBack={() => { if (fromSaleWizard) navigate("/", { replace: true }); else navigate(-1); }} onNewSale={() => navigate("/sale/new")} />;
}
