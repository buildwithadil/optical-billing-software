import { useState, type FormEvent } from "react";
import { useTheme } from "../theme/ThemeProvider";
import { useAuth } from "../auth/AuthContext";
import { Button, Input } from "../components/ui";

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
      <section className="w-full max-w-md rounded-token border border-rule bg-surface p-7 sm:p-10">
        <div className="mb-8">
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted">{theme.appName}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Set up your workspace</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Create the first administrator account to begin.</p>
        </div>

        <form className="space-y-4" onSubmit={submit}>
          <Input id="setup-name" label="Your name" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} />
          <Input id="setup-username" label="Username" autoComplete="username" autoCapitalize="none" required value={username} onChange={(event) => setUsername(event.target.value)} />
          <Input id="setup-password" label="Admin password" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} hint="At least 10 characters." />
          <Input id="setup-confirm-password" label="Confirm password" type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          <Input id="setup-token" label="Setup token" type="password" autoComplete="off" required value={setupToken} onChange={(event) => setSetupToken(event.target.value)} className="font-mono" />

          {visibleError ? (
            <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
              {visibleError}
            </p>
          ) : null}

          <Button className="w-full" type="submit" variant="primary" loading={isBusy}>Create workspace</Button>
        </form>
      </section>
    </main>
  );
}
