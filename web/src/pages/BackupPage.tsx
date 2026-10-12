import { useState } from "react";

const entities = ["customers", "sales", "payments", "prescriptions"] as const;

export function BackupPage() {
  const [busy, setBusy] = useState<string | null>(null);
  function exportEntity(entity: string) {
    setBusy(entity);
    const link = document.createElement("a");
    link.href = `/api/export/${entity}.csv`;
    link.download = `optical-pos-${entity}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => setBusy(null), 1000);
  }
  return <main className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12"><p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Admin settings</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Backup & export</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Exports are generated as streamed CSV files, so large tables are paged through the Worker instead of being assembled in memory. Store them securely with your business records.</p><section className="mt-8 grid gap-4 sm:grid-cols-2">{entities.map((entity) => <article className="rounded-token border border-border bg-surface p-5 shadow-soft" key={entity}><h2 className="font-semibold capitalize">{entity}</h2><p className="mt-2 text-sm text-muted">Download the current {entity} table as CSV.</p><button className="mt-5 min-h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast disabled:opacity-60" type="button" disabled={busy !== null} onClick={() => exportEntity(entity)}>{busy === entity ? "Preparing…" : `Export ${entity}`}</button></article>)}</section><section className="mt-8 rounded-token border border-border bg-bg/50 p-6"><h2 className="text-lg font-semibold">D1 restore</h2><p className="mt-2 text-sm leading-6 text-muted">Keep these CSV exports with your deployment records. Restoring a complete D1 database is performed through Cloudflare D1 tooling by an administrator; this screen does not overwrite live data.</p></section></main>;
}
