import { useId, type TextareaHTMLAttributes } from "react";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  unwrapped?: boolean;
  controlSize?: "default" | "sm";
  wrapperClassName?: string;
}

export function Textarea({ label, hint, error, unwrapped = false, controlSize = "default", wrapperClassName = "", id, className = "", ...props }: TextareaProps) {
  const generatedId = useId();
  const onBlur: TextareaProps["onBlur"] = (event) => {
    if (event.target.value !== event.target.value.trim()) { event.target.value = event.target.value.trim(); props.onChange?.(event); }
    props.onBlur?.(event);
  };
  const styles = `${controlSize === "sm" ? "min-h-20 py-2 text-sm" : "min-h-24 py-3 text-base"} w-full rounded-token border border-rule bg-surface px-3 text-fg outline-none placeholder:text-muted ${className}`;
  if (unwrapped) return <textarea {...props} onBlur={onBlur} id={id} className={styles} />;
  const textareaId = id ?? generatedId;
  return (
    <label className={`block text-sm font-medium text-fg ${wrapperClassName}`} htmlFor={textareaId}>
      {label ? <span className="text-[13px] font-medium text-muted">{label}</span> : null}
      <textarea
        {...props}
        onBlur={onBlur}
        id={textareaId}
        className={`mt-2 ${styles}`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${textareaId}-error` : hint ? `${textareaId}-hint` : undefined}
      />
      {error ? <span className="mt-1 block text-[13px] font-normal text-danger" id={`${textareaId}-error`}>{error}</span> : hint ? <span className="mt-1 block text-[13px] font-normal text-muted" id={`${textareaId}-hint`}>{hint}</span> : null}
    </label>
  );
}
