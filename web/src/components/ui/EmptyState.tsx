import { Inbox } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="flex min-h-48 flex-col items-center justify-center text-center"><Inbox className="size-8 text-muted" strokeWidth={1.5} aria-hidden="true" /><h2 className="mt-4 font-display text-lg font-bold">{title}</h2><p className="mt-2 max-w-sm text-sm text-muted">{description}</p>{action ? <div className="mt-5">{action}</div> : null}</div>;
}
