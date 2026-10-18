export type CustomerFormField = "name" | "phone";

export interface CustomerPrefill {
  name: string;
  phone: string;
  focus: CustomerFormField;
}

export function customerPrefill(search: string): CustomerPrefill {
  const trimmed = search.trim();
  const compact = trimmed.replace(/\s/gu, "");
  const digits = trimmed.replace(/\D/gu, "");
  if (!trimmed) return { name: "", phone: "", focus: "name" };
  const mostlyDigits = digits.length > 0 && digits.length * 2 >= compact.length;
  if (mostlyDigits) return { name: "", phone: digits, focus: "name" };
  return { name: trimmed, phone: "", focus: "phone" };
}
