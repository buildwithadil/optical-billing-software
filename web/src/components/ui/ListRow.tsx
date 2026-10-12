import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

interface ListRowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  children?: ReactNode;
}

export function ListRow({ title, subtitle, value, icon, onClick, href, children }: ListRowProps) {
  const content = <><span className="flex min-w-0 items-center gap-3">{icon ? <span className="text-muted">{icon}</span> : null}<span className="min-w-0"><span className="block truncate font-medium text-fg">{title}</span>{subtitle ? <span className="mt-1 block truncate text-sm text-muted">{subtitle}</span> : null}</span></span>{value ? <span className="ml-auto flex shrink-0 items-center gap-2 text-right text-sm text-muted">{value}{href || onClick ? <ChevronRight className="size-4" aria-hidden="true" /> : null}</span> : children}</>;
  const className = "flex min-h-14 w-full items-center gap-4 border-b border-rule px-1 py-3 text-left transition-colors duration-150 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg";
  if (href) return <a className={className} href={href}>{content}</a>;
  if (onClick) return <button className={className} type="button" onClick={onClick}>{content}</button>;
  return <div className={className}>{content}</div>;
}
