import type { InputHTMLAttributes, ReactNode } from "react";

export function Checkbox({ children, variant = "row", compact = false, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { children: ReactNode; variant?: "row" | "chip"; compact?: boolean }) {
  return <label className={`flex items-center border border-rule px-3 ${variant === "chip" ? "gap-2 rounded-none py-2" : "min-h-11 gap-3 rounded-token"} ${compact ? "text-xs" : "text-sm"}`}><input {...props} type="checkbox" />{children}</label>;
}
