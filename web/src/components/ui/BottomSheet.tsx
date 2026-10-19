import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";

export function BottomSheet({ open, title, children, onClose, sideOnDesktop = false, className = "" }: { open: boolean; title: string; children: ReactNode; onClose: () => void; sideOnDesktop?: boolean; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);
  if (!open) return null;
     return <div className={`fixed inset-0 z-50 flex justify-center bg-fg/50 p-0 ${sideOnDesktop ? "items-end sm:items-stretch sm:justify-end" : "items-end sm:items-center sm:p-4"}`} role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}><section className={`w-full max-w-lg rounded-none border border-rule bg-bg p-5 ${sideOnDesktop ? "sm:h-full" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={title}><div className="mx-auto mb-4 h-1 w-10 rounded-none bg-muted sm:hidden" /><div className="flex items-center justify-between gap-4"><h2 className="font-display text-xl font-bold">{title}</h2><button className="grid size-11 place-items-center rounded-none text-fg hover:bg-surface" type="button" onClick={onClose} aria-label="Close"><X className="size-5" /></button></div><div className="mt-5">{children}</div></section></div>;
}
