import { useState } from "react";
import { Button, Page } from "../components/ui";

const entities = ["customers", "sales", "payments", "prescriptions"] as const;

export function BackupPage() {
  const [busy, setBusy] = useState<string | null>(null);
  function exportEntity(entity: string) { setBusy(entity); const link = document.createElement("a"); link.href = `/api/export/${entity}.csv`; link.download = `optical-pos-${entity}.csv`; document.body.append(link); link.click(); link.remove(); window.setTimeout(() => setBusy(null), 1000); }
  return <Page width="list" className="py-8 sm:py-12"><h1 className="font-display text-3xl font-bold">Backup and export</h1><section className="mt-8 grid gap-4 sm:grid-cols-2">{entities.map((entity) => <article className="border-b border-rule py-5" key={entity}><h2 className="font-display text-lg font-bold capitalize">{entity}</h2><Button className="mt-5" variant="secondary" type="button" disabled={busy !== null} onClick={() => exportEntity(entity)}>{busy === entity ? "Preparing" : `Export ${entity}`}</Button></article>)}</section><section className="mt-8 border-t border-rule pt-6"><h2 className="font-display text-xl font-bold">D1 restore</h2><p className="mt-2 text-sm text-muted">Keep these CSV exports with your deployment records.</p></section></Page>;
}
