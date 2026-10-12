import { Search } from "lucide-react";
import type { InputHTMLAttributes } from "react";

export function SearchField({ label = "Search", className = "", ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className="block text-sm font-medium text-fg" htmlFor={props.id}>
      <span className="sr-only">{label}</span>
      <span className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          {...props}
          className={`h-12 w-full rounded-token border border-rule bg-surface pl-11 pr-3 text-base text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2 ${className}`}
          aria-label={label}
        />
      </span>
    </label>
  );
}
