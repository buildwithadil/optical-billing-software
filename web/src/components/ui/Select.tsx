import { useId, type ReactNode, type SelectHTMLAttributes } from "react";

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  unwrapped?: boolean;
  controlSize?: "default" | "sm";
  wrapperClassName?: string;
}

export function Select({ label, hint, error, unwrapped = false, controlSize = "default", wrapperClassName = "", id, className = "", children, ...props }: SelectProps) {
  const generatedId = useId();
  const styles = `${controlSize === "sm" ? "h-11 text-sm" : "h-12 text-base"} w-full rounded-token border border-rule bg-surface px-3 text-fg outline-none ${className}`;
  if (unwrapped) return <select {...props} id={id} className={styles}>{children}</select>;
  const selectId = id ?? generatedId;
  return (
    <label className={`block text-sm font-medium text-fg ${wrapperClassName}`} htmlFor={selectId}>
      {label ? <span className="text-[13px] font-medium text-muted">{label}</span> : null}
      <select
        {...props}
        id={selectId}
        className={`mt-2 ${styles}`}
        aria-label={props["aria-label"] ?? label}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${selectId}-error` : hint ? `${selectId}-hint` : undefined}
      >
        {children}
      </select>
      {error ? <span className="mt-1 block text-[13px] font-normal text-danger" id={`${selectId}-error`}>{error}</span> : hint ? <span className="mt-1 block text-[13px] font-normal text-muted" id={`${selectId}-hint`}>{hint}</span> : null}
    </label>
  );
}
