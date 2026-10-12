import { Link } from "react-router-dom";

export function ForbiddenPage() {
  return (
    <main className="flex min-h-[calc(100vh-8rem)] items-center justify-center px-5 py-10">
      <section className="max-w-md text-center">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">403</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">No access to this area</h1>
        <p className="mt-4 text-sm leading-6 text-muted">Your account does not have permission to view this page.</p>
        <Link className="mt-7 inline-flex h-11 items-center rounded-token bg-accent px-5 font-medium text-accent-contrast" to="/">
          Back to home
        </Link>
      </section>
    </main>
  );
}
