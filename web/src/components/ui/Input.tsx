import type { InputHTMLAttributes, ReactNode } from "react";

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  label?: string;
  hint?: string;
  error?: string | null;
  prefix?: ReactNode;
}

export function Input({ label, hint, error, prefix, id, className = "", ...props }: InputProps) {
  const inputId = id ?? `input-${label?.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-") ?? "field"}`;
  return (
    <label className="block text-sm font-medium text-fg" htmlFor={inputId}>
      {label ? <span className="text-[13px] font-medium text-muted">{label}</span> : null}
      <span className="relative mt-2 block">
        {prefix ? <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{prefix}</span> : null}
        <input
          {...props}
          id={inputId}
          className={`h-12 w-full rounded-token border border-rule bg-surface px-3 text-base text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2 ${prefix ? "pl-10" : ""} ${className}`}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
        />
      </span>
      {error ? <span className="mt-1 block text-[13px] font-normal text-danger" id={`${inputId}-error`}>{error}</span> : hint ? <span className="mt-1 block text-[13px] font-normal text-muted" id={`${inputId}-hint`}>{hint}</span> : null}
    </label>
  );
}
