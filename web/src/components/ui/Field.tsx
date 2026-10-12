import type { ReactNode } from "react";

export function Field({ label, children, hint, className = "" }: { label: ReactNode; children: ReactNode; hint?: string; className?: string }) {
  return <label className={`block text-sm font-medium ${className}`}>{label}{children}{hint ? <span className="mt-1 block text-xs font-normal leading-5 text-muted">{hint}</span> : null}</label>;
}
