import type { ReactNode } from "react";

export function BottomBar({ label, value, action, children }: { label?: string; value?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-rule bg-bg px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"><div className="mx-auto flex max-w-[560px] items-center justify-between gap-4">{children ?? <div><p className="text-[13px] text-muted">{label}</p><p className="font-display text-xl font-bold tabular-nums">{value}</p></div>}{action}</div></div>;
}
