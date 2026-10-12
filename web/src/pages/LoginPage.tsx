import { useState, type FormEvent } from "react";
import { useTheme } from "../theme/ThemeProvider";
import { useAuth } from "../auth/AuthContext";

export function LoginPage() {
  const { theme } = useTheme();
  const { login, isBusy, error, clearError } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearError();
    try {
      await login(username, password);
    } catch {
      // AuthContext exposes the user-facing error.
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-5 py-10 text-text">
      <section className="w-full max-w-md rounded-token border border-border bg-surface/95 p-7 shadow-soft sm:p-10">
        <div className="mb-8">
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">{theme.appName}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Sign in to continue to your billing workspace.</p>
        </div>

        <form className="space-y-5" onSubmit={submit}>
          <div>
            <label className="text-sm font-medium" htmlFor="username">Username</label>
            <input
              id="username"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text placeholder:text-muted"
              autoComplete="username"
              autoCapitalize="none"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>

          <div>
            <label className="text-sm font-medium" htmlFor="password">Password or PIN</label>
            <input
              id="password"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text placeholder:text-muted"
              type="password"
              autoComplete="current-password"
              inputMode="text"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          {error ? (
            <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}

          <button
            className="h-12 w-full rounded-token bg-accent px-4 font-medium text-accent-contrast transition hover:bg-accent/90 disabled:cursor-wait disabled:opacity-60"
            type="submit"
            disabled={isBusy}
          >
            {isBusy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
