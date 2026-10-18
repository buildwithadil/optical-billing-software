import { useState, type FormEvent } from "react";
import { useTheme } from "../theme/ThemeProvider";
import { useAuth } from "../auth/AuthContext";
import { Button, Input } from "../components/ui";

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
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-5 py-10 text-text">
      <section className="w-full max-w-md rounded-token border border-rule bg-surface p-7 sm:p-10">
        <div className="mb-8">
          <p className="text-sm text-muted">{theme.appName}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Sign in to continue to your billing workspace.</p>
        </div>

        <form className="space-y-5" onSubmit={submit}>
          <Input
              id="username"
              label="Username"
              autoComplete="username"
              autoCapitalize="none"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
          />

          <Input
              id="password"
              label="Password or PIN"
              type="password"
              autoComplete="current-password"
              inputMode="text"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
          />

          {error ? (
            <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}

          <Button className="w-full" type="submit" variant="primary" loading={isBusy}>Sign in</Button>
        </form>
      </section>
       <p className="mt-8 text-xs text-muted"><a className="underline-offset-2 hover:text-fg hover:underline" href="https://buildwithadil.github.io/" target="_blank" rel="noopener noreferrer">Powered by buildwithadil</a></p>
    </main>
  );
}
