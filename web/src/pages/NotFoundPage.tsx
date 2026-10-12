import { Link } from "react-router-dom";

export function NotFoundPage() {
  return <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-center"><section><p className="text-sm text-muted">404</p><h1 className="mt-3 font-display text-3xl font-bold">Page not found</h1><p className="mt-3 text-sm text-muted">The page you requested is not available.</p><Link className="mt-6 inline-flex min-h-12 items-center rounded-token bg-accent px-5 text-base font-semibold text-accent-contrast" to="/">Go home</Link></section></main>;
}
