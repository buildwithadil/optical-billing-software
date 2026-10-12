interface SegmentedControlProps<T extends string> {
  label?: string;
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({ label, value, options, onChange }: SegmentedControlProps<T>) {
  return (
    <div>
      {label ? <p className="mb-2 text-[13px] font-medium text-muted">{label}</p> : null}
      <div className="grid min-h-11 grid-flow-col auto-cols-fr rounded-token border border-rule bg-surface p-1" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={option.disabled}
            aria-pressed={value === option.value}
            className={`min-h-10 rounded-sm px-3 text-sm font-semibold transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40 ${value === option.value ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
