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
  activeShopId: string | null;
  setActiveShopId: (shopId: string) => void;
  isBusy: boolean;
  error: string | null;
  login: (username: string, password: string) => Promise<void>;
  setupAccount: (username: string, name: string, password: string, setupToken: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshShops: () => Promise<void>;
  retry: () => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_CACHE_KEY = "optical-pos-auth-state";
const ACTIVE_SHOP_KEY = "optical-pos-active-shop";

function storedShopId(): string | null {
  try { return window.localStorage.getItem(ACTIVE_SHOP_KEY); } catch { return null; }
}

function saveShopId(shopId: string | null): void {
  try {
    if (shopId) window.localStorage.setItem(ACTIVE_SHOP_KEY, shopId);
    else window.localStorage.removeItem(ACTIVE_SHOP_KEY);
  } catch { /* Shop switching still works when storage is unavailable. */ }
}

function assignedShopId(shops: PublicShop[], preferred: string | null): string | null {
  return shops.some((shop) => shop.id === preferred) ? preferred : shops[0]?.id ?? null;
}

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
  const [activeShopId, setActiveShopIdState] = useState<string | null>(null);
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
        const nextShopId = assignedShopId(me.shops, storedShopId());
        setActiveShopIdState(nextShopId);
        saveShopId(nextShopId);
        setSetupOpen(false);
        setStatus("authenticated");
        return;
      }

      const cached = cachedAuth();
      if (cached && meResult.reason instanceof TypeError) {
        setUser(cached.user);
        setShops(cached.shops);
        const nextShopId = assignedShopId(cached.shops, storedShopId());
        setActiveShopIdState(nextShopId);
        saveShopId(nextShopId);
        setSetupOpen(false);
        setStatus("authenticated");
        return;
      }

      setUser(null);
      setShops([]);
      setActiveShopIdState(null);
      saveShopId(null);
      try { window.localStorage.removeItem(AUTH_CACHE_KEY); } catch { /* Best effort. */ }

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
      setActiveShopIdState(null);
      saveShopId(null);
      try { window.localStorage.removeItem(AUTH_CACHE_KEY); } catch { /* Best effort. */ }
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
      const nextShopId = assignedShopId(me.shops, storedShopId());
      setActiveShopIdState(nextShopId);
      saveShopId(nextShopId);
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
      setActiveShopIdState(null);
      saveShopId(null);
      try { window.localStorage.removeItem(AUTH_CACHE_KEY); } catch { /* Best effort. */ }
      setStatus("unauthenticated");
      setSetupOpen(false);
      setIsBusy(false);
    }
  }

  function setActiveShopId(shopId: string): void {
    if (!shops.some((shop) => shop.id === shopId)) return;
    setActiveShopIdState(shopId);
    saveShopId(shopId);
  }

  async function refreshShops(): Promise<void> {
    const me = validateMe(await apiRequest<unknown>("/api/auth/me"));
    saveAuth(me);
    setUser(me.user);
    setShops(me.shops);
    const nextShopId = assignedShopId(me.shops, storedShopId() ?? activeShopId);
    setActiveShopIdState(nextShopId);
    saveShopId(nextShopId);
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      setupOpen,
      user,
      shops,
      activeShopId,
      setActiveShopId,
      isBusy,
      error,
      login,
      setupAccount,
      logout,
      refreshShops,
      retry: () => setRetryKey((value) => value + 1),
      clearError: () => setError(null)
    }),
    [status, setupOpen, user, shops, activeShopId, isBusy, error]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
