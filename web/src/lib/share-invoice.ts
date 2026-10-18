import type { SaleResponse } from "./sales";
import type { BrandLogo } from "../../../shared/schemas";

export type ShareInvoiceResult = "shared" | "saved" | "cancelled";

function canShareFile(file: File): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  try { return navigator.canShare({ files: [file] }); }
  catch { return false; }
}

function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    // Keep the object URL alive until the browser has started consuming it.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export async function shareInvoice(sale: SaleResponse, brandLogos: readonly BrandLogo[] = []): Promise<ShareInvoiceResult> {
  // Neither jsPDF nor the embedded font is loaded into the initial application bundle.
  const { buildInvoicePdf, invoicePdfFilename } = await import("./invoice-pdf");
  const pdf = await buildInvoicePdf(sale, brandLogos);
  const file = new File([pdf.output("arraybuffer")], invoicePdfFilename(sale.invoice_no), { type: "application/pdf" });
  if (!canShareFile(file)) {
    downloadFile(file);
    return "saved";
  }
  try {
    await navigator.share({ files: [file], title: `Invoice ${sale.invoice_no}`, text: `Your invoice from ${sale.shop_snapshot.name}.` });
    return "shared";
  } catch (error: unknown) {
    if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return "cancelled";
    throw error;
  }
}
