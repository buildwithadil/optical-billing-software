import type { ButtonHTMLAttributes } from "react";

export function ActionCard({ variant = "outlined", selected = false, children, className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "outlined" | "navigation"; selected?: boolean }) {
  const styles = variant === "navigation"
    ? `px-4 py-3 ${selected ? "bg-accent/10 text-accent" : "text-muted hover:bg-surface hover:text-fg"}`
    : `border ${selected ? "border-accent bg-accent/10" : "border-rule hover:bg-surface"}`;
  return <button {...props} className={`rounded-token text-left ${styles} ${className}`}>{children}</button>;
}
