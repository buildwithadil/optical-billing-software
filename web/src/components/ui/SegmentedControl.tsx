interface SegmentedControlProps<T extends string> {
  label?: string;
  className?: string;
  variant?: "default" | "chips" | "steps" | "inset";
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean; selected?: boolean }>;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({ label, className = "", variant = "default", value, options, onChange }: SegmentedControlProps<T>) {
  const groupStyles = {
    default: "grid min-h-11 grid-flow-col auto-cols-fr rounded-none border border-rule bg-surface p-1",
    chips: "flex flex-wrap gap-2",
    steps: "grid grid-cols-2 gap-2 sm:grid-cols-5",
    inset: "grid grid-cols-2 gap-2 rounded-none bg-bg p-1"
  }[variant];
  return (
    <div className={className}>
      {label ? <p className="mb-2 text-[13px] font-medium text-muted">{label}</p> : null}
      <div className={groupStyles} role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={option.disabled}
            aria-pressed={value === option.value}
            className={`${variant === "chips" ? "rounded-none border px-3 py-2 text-xs" : variant === "steps" ? "rounded-none border border-rule px-2 py-3 text-center text-xs font-semibold" : variant === "inset" ? "min-h-11 rounded-none text-sm font-medium" : "min-h-10 rounded-none px-3 text-sm font-semibold"} transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40 ${(option.selected ?? value === option.value) ? variant === "inset" ? "bg-surface" : "border-fg bg-fg text-bg" : variant === "steps" ? "bg-surface text-muted" : variant === "chips" ? "border-rule text-fg hover:bg-surface" : "text-muted hover:text-fg"}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
