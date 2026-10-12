import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({ variant = "secondary", loading = false, icon, disabled, children, className = "", ...props }: ButtonProps) {
  const styles = {
    primary: "bg-accent text-accent-contrast border border-accent",
    secondary: "border border-rule bg-transparent text-fg hover:bg-surface",
    ghost: "border border-transparent text-fg hover:bg-surface",
    danger: "border border-danger bg-transparent text-danger hover:bg-danger/10"
  }[variant];

  return (
    <button
      {...props}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-token px-4 text-base font-semibold transition-opacity duration-150 ease-out focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 ${styles} ${className}`}
      disabled={disabled || loading}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : icon}
      <span>{loading ? "Working" : children}</span>
    </button>
  );
}
