import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  authMeResponseSchema,
  loginResponseSchema,
  setupStatusSchema,
  type AuthMeResponse,
  type PublicShop,
  type PublicUser
} from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";

export type AuthStatus = "loading" | "setup" | "unauthenticated" | "authenticated" | "error";

interface AuthContextValue {
  status: AuthStatus;
  setupOpen: boolean;
  user: PublicUser | null;
  shops: PublicShop[];
  isBusy: boolean;
  error: string | null;
  login: (username: string, password: string) => Promise<void>;
  setupAccount: (username: string, name: string, password: string, setupToken: string) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_CACHE_KEY = "optical-pos-auth-state";

function cachedAuth(): AuthMeResponse | null {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(AUTH_CACHE_KEY) ?? "null");
    const result = authMeResponseSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch { return null; }
}

function saveAuth(value: AuthMeResponse): void {
  try { window.localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(value)); } catch { /* Best-effort offline state. */ }
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Unable to reach the Worker. Please try again.";
}

function validateMe(payload: unknown): AuthMeResponse {
  return authMeResponseSchema.parse(payload);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [setupOpen, setSetupOpen] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [shops, setShops] = useState<PublicShop[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setStatus("loading");
      setError(null);

      const [setupResult, meResult] = await Promise.allSettled([
        apiRequest<unknown>("/api/auth/setup"),
        apiRequest<unknown>("/api/auth/me")
      ]);

      if (cancelled) return;

      if (meResult.status === "fulfilled") {
        const me = validateMe(meResult.value);
        saveAuth(me);
        setUser(me.user);
        setShops(me.shops);
        setSetupOpen(false);
        setStatus("authenticated");
        return;
      }

      const cached = cachedAuth();
      if (cached && meResult.reason instanceof TypeError) {
        setUser(cached.user);
        setShops(cached.shops);
        setSetupOpen(false);
        setStatus("authenticated");
        return;
      }

      if (setupResult.status === "fulfilled") {
        const setup = setupStatusSchema.parse(setupResult.value);
        setSetupOpen(setup.open);
        setStatus(setup.open ? "setup" : "unauthenticated");
        return;
      }

      const isExpectedUnauthenticated =
        meResult.reason instanceof ApiError && meResult.reason.status === 401;
      if (isExpectedUnauthenticated) {
        setStatus("unauthenticated");
      } else {
        setStatus("error");
        setError(errorMessage(setupResult.reason));
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [retryKey]);

  useEffect(() => {
    function expireSession() {
      setUser(null);
      setShops([]);
      setStatus("unauthenticated");
      setError("Your session expired. Sign in again; your saved sale draft is still on this device.");
    }
    window.addEventListener("optical-pos:session-expired", expireSession);
    return () => window.removeEventListener("optical-pos:session-expired", expireSession);
  }, []);

  async function login(username: string, password: string): Promise<void> {
    setIsBusy(true);
    setError(null);

    try {
      const response = await jsonRequest<unknown>("/api/auth/login", "POST", { username, password });
      loginResponseSchema.parse(response);
      const me = validateMe(await apiRequest<unknown>("/api/auth/me"));
      saveAuth(me);
      setUser(me.user);
      setShops(me.shops);
      setSetupOpen(false);
      setStatus("authenticated");
    } catch (caught) {
      setError(errorMessage(caught));
      throw caught;
    } finally {
      setIsBusy(false);
    }
  }

  async function setupAccount(
    username: string,
    name: string,
    password: string,
    setupToken: string
  ): Promise<void> {
    setIsBusy(true);
    setError(null);

    try {
      await jsonRequest("/api/auth/setup", "POST", {
        username,
        name,
        password,
        setup_token: setupToken
      });
      await login(username, password);
    } catch (caught) {
      setError(errorMessage(caught));
      throw caught;
    } finally {
      setIsBusy(false);
    }
  }

  async function logout(): Promise<void> {
    setIsBusy(true);
    try {
      await jsonRequest("/api/auth/logout", "POST", {});
    } catch {
      // Clear local auth state even if the network is unavailable.
    } finally {
      setUser(null);
      setShops([]);
      setStatus("unauthenticated");
      setSetupOpen(false);
      setIsBusy(false);
    }
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      setupOpen,
      user,
      shops,
      isBusy,
      error,
      login,
      setupAccount,
      logout,
      retry: () => setRetryKey((value) => value + 1),
      clearError: () => setError(null)
    }),
    [status, setupOpen, user, shops, isBusy, error]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
