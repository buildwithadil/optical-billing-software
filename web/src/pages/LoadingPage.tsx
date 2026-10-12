export function LoadingPage({ message = "Preparing your workspace" }: { message?: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-text">
      <div className="text-center">
        <div className="mx-auto h-8 w-8 animate-pulse rounded-full bg-accent/20" aria-hidden="true" />
        <p className="mt-4 text-sm text-muted" aria-live="polite">
          {message}
        </p>
      </div>
    </main>
  );
}
