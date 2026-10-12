import { useState, type FormEvent } from "react";
import { useTheme } from "../theme/ThemeProvider";
import { useAuth } from "../auth/AuthContext";

export function SetupPage() {
  const { theme } = useTheme();
  const { setupAccount, isBusy, error, clearError } = useAuth();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearError();
    setFormError(null);

    if (password.length < 10) {
      setFormError("The first admin password must be at least 10 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    try {
      await setupAccount(username, name, password, setupToken);
    } catch {
      // AuthContext exposes the user-facing error.
    }
  }

  const visibleError = formError ?? error;

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-5 py-10 text-text">
      <section className="w-full max-w-md rounded-token border border-border bg-surface/95 p-7 shadow-soft sm:p-10">
        <div className="mb-8">
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">{theme.appName}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Set up your workspace</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Create the first administrator account to begin.</p>
        </div>

        <form className="space-y-4" onSubmit={submit}>
          <div>
            <label className="text-sm font-medium" htmlFor="setup-name">Your name</label>
            <input
              id="setup-name"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text"
              autoComplete="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div>
            <label className="text-sm font-medium" htmlFor="setup-username">Username</label>
            <input
              id="setup-username"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text"
              autoComplete="username"
              autoCapitalize="none"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>

          <div>
            <label className="text-sm font-medium" htmlFor="setup-password">Admin password</label>
            <input
              id="setup-password"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <p className="mt-2 text-xs text-muted">At least 10 characters.</p>
          </div>

          <div>
            <label className="text-sm font-medium" htmlFor="setup-confirm-password">Confirm password</label>
            <input
              id="setup-confirm-password"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 text-text"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </div>

          <div>
            <label className="text-sm font-medium" htmlFor="setup-token">Setup token</label>
            <input
              id="setup-token"
              className="mt-2 h-12 w-full rounded-token border border-border bg-bg px-4 font-mono text-sm text-text"
              type="password"
              autoComplete="off"
              required
              value={setupToken}
              onChange={(event) => setSetupToken(event.target.value)}
            />
          </div>

          {visibleError ? (
            <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
              {visibleError}
            </p>
          ) : null}

          <button
            className="h-12 w-full rounded-token bg-accent px-4 font-medium text-accent-contrast transition hover:bg-accent/90 disabled:cursor-wait disabled:opacity-60"
            type="submit"
            disabled={isBusy}
          >
            {isBusy ? "Creating workspace…" : "Create workspace"}
          </button>
        </form>
      </section>
    </main>
  );
}
