import { Check } from "lucide-react";
import type { ReactNode } from "react";

type BadgeVariant = "paid" | "due" | "cancelled" | "neutral";

export function Badge({ variant = "neutral", children }: { variant?: BadgeVariant; children: ReactNode }) {
  const styles = {
    paid: "border border-fg text-fg",
    due: "bg-fg text-bg",
    cancelled: "bg-surface text-muted",
    neutral: "border border-rule text-muted"
  }[variant];
  return <span className={`inline-flex min-h-6 items-center gap-1 rounded-none px-2 text-[13px] font-medium ${styles}`}>{variant === "paid" ? <Check className="size-3.5" aria-hidden="true" /> : null}{children}</span>;
}
