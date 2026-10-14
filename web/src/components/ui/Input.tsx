import { useId, type InputHTMLAttributes, type ReactNode } from "react";

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  label?: ReactNode;
  hint?: string;
  helper?: string;
  error?: string | null;
  prefix?: ReactNode;
  unwrapped?: boolean;
  controlSize?: "default" | "sm";
  wrapperClassName?: string;
}

export function Input({ label, hint, helper, error, prefix, unwrapped = false, controlSize = "default", wrapperClassName = "", id, className = "", ...props }: InputProps) {
  const generatedId = useId();
  if (unwrapped) return <input {...props} id={id} className={`${controlSize === "sm" ? "h-11 text-sm" : "h-12 text-base"} w-full rounded-token border border-rule bg-surface px-3 text-fg outline-none placeholder:text-muted ${className}`} />;
  const inputId = id ?? generatedId;
  return (
    <label className={`block text-sm font-medium text-fg ${wrapperClassName}`} htmlFor={inputId}>
      {label ? <span className="text-[13px] font-medium text-muted">{label}</span> : null}
      <span className="relative mt-2 block">
        {prefix ? <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{prefix}</span> : null}
        <input
          {...props}
          id={inputId}
          className={`${controlSize === "sm" ? "h-11 text-sm" : "h-12 text-base"} w-full rounded-token border border-rule bg-surface px-3 text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-fg focus-visible:ring-offset-2 ${prefix ? "pl-10" : ""} ${className}`}
          aria-invalid={Boolean(error)}
           aria-describedby={error ? `${inputId}-error` : hint || helper ? `${inputId}-hint` : undefined}
        />
      </span>
      {error ? <span className="mt-1 block text-[13px] font-normal text-danger" id={`${inputId}-error`}>{error}</span> : hint || helper ? <span className="mt-1 block text-[13px] font-normal text-muted" id={`${inputId}-hint`}>{hint ?? helper}</span> : null}
    </label>
  );
}
