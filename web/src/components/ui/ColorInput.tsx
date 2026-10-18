import type { ChangeEventHandler, FocusEventHandler } from "react";

export function ColorInput({ value, onChange, showText = false, name, onBlur, error }: { value: string; onChange: ChangeEventHandler<HTMLInputElement>; showText?: boolean; name?: string; onBlur?: FocusEventHandler<HTMLInputElement>; error?: string | null }) {
  if (!showText) return <input name={name} onBlur={onBlur} aria-invalid={Boolean(error)} className="mt-2 h-11 w-full rounded-token border border-rule bg-surface px-2" type="color" value={value} onChange={onChange} />;
  return <div className="mt-2 flex h-12 items-center gap-3 rounded-none border border-rule bg-surface px-2"><input aria-label="Choose colour" className="h-8 w-12 rounded-none border-0 bg-transparent" type="color" value={value} onChange={onChange} onBlur={onBlur} /><input name={name} onBlur={onBlur} aria-invalid={Boolean(error)} maxLength={7} aria-label="Hex colour" className="min-w-0 flex-1 bg-transparent px-2 text-base uppercase outline-none" value={value} onChange={onChange} /></div>;
}
