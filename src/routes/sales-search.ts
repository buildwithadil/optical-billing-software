export type SalesSearchMode = "none" | "digits" | "text";
export type SalesSearchScope = "name_phone_invoice" | "name_invoice";

export interface SalesSearchRow {
  invoice_no: string;
  customer_name: string;
  customer_phone: string;
}

export function salesSearchMode(value: string): SalesSearchMode {
  const query = value.trim();
  if (query.length < 2) return "none";
  return /^\d+$/u.test(query) ? "digits" : "text";
}

export function salesSearchMatches(row: SalesSearchRow, value: string, scope: SalesSearchScope = "name_phone_invoice"): boolean {
  const query = value.trim().toLocaleLowerCase();
  const mode = salesSearchMode(value);
  if (mode === "none") return true;
  if (mode === "digits") return row.invoice_no.toLocaleLowerCase().includes(query) || (scope === "name_phone_invoice" && row.customer_phone.includes(query));
  return row.customer_name.toLocaleLowerCase().includes(query) || row.invoice_no.toLocaleLowerCase().includes(query);
}
