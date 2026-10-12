import type { ReactNode } from "react";

export function Toast({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-token bg-fg px-4 py-3 text-sm text-bg" role="status">{children}{onDismiss ? <button className="min-h-8 px-2 underline" type="button" onClick={onDismiss}>Dismiss</button> : null}</div>;
}
