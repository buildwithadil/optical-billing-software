import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { phoneControlValue } from "../../lib/form-validation";

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  label?: ReactNode;
  hint?: string;
  helper?: string;
  error?: string | null;
  prefix?: ReactNode;
  unwrapped?: boolean;
  controlSize?: "default" | "sm";
  wrapperClassName?: string;
  phone?: boolean;
}

export function Input({ label, hint, helper, error, prefix, unwrapped = false, controlSize = "default", wrapperClassName = "", phone = false, id, className = "", ...props }: InputProps) {
  const generatedId = useId();
  // Native maxLength would truncate +91/spaced pastes before onChange can normalize them.
  // Phone maxLength is enforced on the normalized digits instead.
  const controlProps = { ...props, ...(phone ? { inputMode: "numeric" as const, maxLength: undefined } : {}) };
  const onBlur: InputProps["onBlur"] = (event) => {
    if (props.type !== "password" && props.type !== "file" && typeof props.value === "string" && event.target.value !== event.target.value.trim()) {
      event.target.value = event.target.value.trim();
      props.onChange?.(event);
    }
    props.onBlur?.(event);
  };
  const onChange: InputProps["onChange"] = (event) => {
    if (phone) {
      const next = phoneControlValue(event.target.value, props.maxLength ?? 10);
      if (next === null) { event.target.value = String(props.value ?? ""); return; }
      event.target.value = next;
    } else if (props.inputMode === "numeric" && props.type !== "number" && !/^\d*$/u.test(event.target.value)) return;
    props.onChange?.(event);
  };
  if (unwrapped) return <input {...controlProps} onChange={onChange} onBlur={onBlur} id={id} aria-invalid={Boolean(error) || props["aria-invalid"]} className={`${controlSize === "sm" ? "h-11 text-sm" : "h-12 text-base"} w-full rounded-token border border-rule bg-surface px-3 text-fg outline-none placeholder:text-muted ${className}`} />;
  const inputId = id ?? generatedId;
  return (
    <label className={`block text-sm font-medium text-fg ${wrapperClassName}`} htmlFor={inputId}>
      {label ? <span className="text-[13px] font-medium text-muted">{label}</span> : null}
      <span className="relative mt-2 block">
        {prefix ? <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{prefix}</span> : null}
        <input
          {...controlProps}
          onChange={onChange}
          onBlur={onBlur}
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
