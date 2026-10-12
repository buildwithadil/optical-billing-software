import { useEffect, useState } from "react";
import { apiRequest } from "../lib/api";

export function AdminCheckPage() {
  const [status, setStatus] = useState<"checking" | "passed" | "failed">("checking");

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        await apiRequest("/api/auth/admin-check");
        if (!cancelled) setStatus("passed");
      } catch {
        if (!cancelled) setStatus("failed");
      }
    }

    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
      <section className="rounded-token border border-border bg-surface/90 p-7 shadow-soft sm:p-10">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">Permission check</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Admin route</h1>
        <p className="mt-4 text-sm leading-6 text-muted" aria-live="polite">
          {status === "checking" ? "Checking the server permission…" : null}
          {status === "passed" ? "The server confirmed administrator access." : null}
          {status === "failed" ? "The server rejected this permission check." : null}
        </p>
      </section>
    </main>
  );
}
