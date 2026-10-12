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
  return <main className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12"><p className="text-sm text-muted">Admin settings</p><h1 className="mt-1 font-display text-3xl font-bold">Backup and export</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Exports are generated as streamed CSV files. Store them securely with your business records.</p><section className="mt-8 grid gap-4 sm:grid-cols-2">{entities.map((entity) => <article className="rounded-token border border-rule bg-surface p-5" key={entity}><h2 className="font-display text-lg font-bold capitalize">{entity}</h2><p className="mt-2 text-sm text-muted">Download the current {entity} table as CSV.</p><button className="mt-5 min-h-12 rounded-token bg-accent px-4 text-base font-semibold text-accent-contrast disabled:opacity-60" type="button" disabled={busy !== null} onClick={() => exportEntity(entity)}>{busy === entity ? "Preparing" : `Export ${entity}`}</button></article>)}</section><section className="mt-8 rounded-token border border-rule bg-surface p-6"><h2 className="font-display text-xl font-bold">D1 restore</h2><p className="mt-2 text-sm leading-6 text-muted">Keep these CSV exports with your deployment records. Complete D1 restores are performed through Cloudflare D1 tooling by an administrator.</p></section></main>;
}
