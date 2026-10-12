import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-solid" | "link" | "danger-link";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: ReactNode;
  size?: "default" | "sm" | "inline" | "icon";
}

export function Button({ variant = "secondary", size = "default", loading = false, icon, disabled, children, className = "", ...props }: ButtonProps) {
  const styles = {
    primary: "bg-accent text-accent-contrast border border-accent",
    secondary: "border border-rule bg-transparent text-fg hover:bg-surface",
    ghost: "border border-transparent text-fg hover:bg-surface",
    danger: "border border-danger bg-transparent text-danger hover:bg-danger/10",
    "danger-solid": "bg-danger text-danger-contrast",
    link: "text-muted underline",
    "danger-link": "text-danger"
  }[variant];
  const sizing = {
    default: "min-h-12 px-4 text-base font-semibold",
    sm: "min-h-11 px-4 text-sm font-medium",
    inline: "text-sm font-medium",
    icon: "size-11 shrink-0"
  }[size];

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-token transition-opacity duration-150 ease-out focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 ${sizing} ${styles} ${className}`}
      disabled={disabled || loading}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : icon}
      <span>{loading ? "Working" : children}</span>
    </button>
  );
}
