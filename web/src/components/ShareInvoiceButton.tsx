import { useRef, useState } from "react";
import type { BrandLogo } from "../../../shared/schemas";
import type { SaleResponse } from "../lib/sales";
import { shareInvoice } from "../lib/share-invoice";
import { Button, useToast } from "./ui";

export function ShareInvoiceButton({ sale, brandLogos = [], className = "" }: { sale: SaleResponse; brandLogos?: readonly BrandLogo[]; className?: string }) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const toast = useToast();

  async function share(): Promise<void> {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await shareInvoice(sale, brandLogos);
      if (result === "saved") toast.show("Invoice downloaded");
      if (result === "shared") toast.show("Invoice shared");
    } catch (caught) {
      toast.showError(caught);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Button className={className} variant="secondary" size="sm" type="button" loading={busy} aria-busy={busy} onClick={() => void share()}>Share invoice</Button>;
}
