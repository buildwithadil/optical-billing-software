export type SalesSearchMode = "none" | "digits" | "text";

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

export function salesSearchMatches(row: SalesSearchRow, value: string): boolean {
  const query = value.trim().toLocaleLowerCase();
  const mode = salesSearchMode(value);
  if (mode === "none") return true;
  if (mode === "digits") return row.customer_phone.includes(query) || row.invoice_no.toLocaleLowerCase().includes(query);
  return row.customer_name.toLocaleLowerCase().includes(query) || row.invoice_no.toLocaleLowerCase().includes(query);
}
