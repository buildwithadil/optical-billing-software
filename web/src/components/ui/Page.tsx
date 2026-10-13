import type { ReactNode } from "react";

export function Page({ children, width = "list", className = "", noBottomPadding = false }: { children: ReactNode; width?: "list" | "form" | "wizard"; className?: string; noBottomPadding?: boolean }) {
  return <main className={`page-container ${noBottomPadding ? "no-mobile-tabs" : ""} ${className}`} data-width={width}>{children}</main>;
}
