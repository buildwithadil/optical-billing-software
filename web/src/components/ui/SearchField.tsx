import { Search } from "lucide-react";
import { useId, type InputHTMLAttributes } from "react";

export function SearchField({ label = "Search", className = "", error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string | null }) {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  return (
    <label className="block text-sm font-medium text-fg" htmlFor={id}>
      <span className="sr-only">{label}</span>
      <span className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          {...props}
          id={id}
          maxLength={60}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onBlur={(event) => { if (event.target.value !== event.target.value.trim()) { event.target.value = event.target.value.trim(); props.onChange?.(event); } props.onBlur?.(event); }}
          className={`h-12 w-full rounded-token border border-rule bg-surface pl-11 pr-3 text-base text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2 ${className}`}
          aria-label={label}
        />
      </span>
      {error ? <span id={`${id}-error`} className="mt-1 block text-[13px] font-normal text-danger">{error}</span> : null}
    </label>
  );
}
