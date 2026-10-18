import { useEffect, useRef, useState } from "react";
import type { BrandLogo } from "../../../shared/schemas";
import type { SaleResponse } from "../lib/sales";
import { shareInvoice } from "../lib/share-invoice";
import { Button, Toast } from "./ui";

export function ShareInvoiceButton({ sale, brandLogos = [], className = "" }: { sale: SaleResponse; brandLogos?: readonly BrandLogo[]; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function share(): Promise<void> {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await shareInvoice(sale, brandLogos);
      if (result === "saved") setMessage("PDF saved.");
    } catch {
      setMessage("Unable to share invoice. Please try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <>
    <Button className={className} variant="secondary" size="sm" type="button" loading={busy} aria-busy={busy} onClick={() => void share()}>Share invoice</Button>
    {message ? <div className="no-print"><Toast onDismiss={() => setMessage(null)}>{message}</Toast></div> : null}
  </>;
}
