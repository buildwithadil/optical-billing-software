import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  authMeResponseSchema,
  authSessionResponseSchema,
  loginResponseSchema,
  setupStatusSchema,
  type AuthMeResponse,
  type PublicShop,
  type PublicUser
} from "../../../shared/schemas";
import { ApiError, apiRequest, jsonRequest } from "../lib/api";
import { clearPrivateCaches } from "../lib/sales";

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
const AUTH_CACHE_PREFIX = "optical-pos-auth-state:";
const ACTIVE_SHOP_PREFIX = "optical-pos-active-shop:";

function authCacheKey(userId: string): string { return `${AUTH_CACHE_PREFIX}${encodeURIComponent(userId)}`; }
function activeShopKey(userId: string): string { return `${ACTIVE_SHOP_PREFIX}${encodeURIComponent(userId)}`; }

function storedShopId(userId: string): string | null {
  try { return window.localStorage.getItem(activeShopKey(userId)); } catch { return null; }
}

function saveShopId(userId: string, shopId: string | null): void {
  try {
    if (shopId) window.localStorage.setItem(activeShopKey(userId), shopId);
    else window.localStorage.removeItem(activeShopKey(userId));
  } catch { /* Shop switching still works when storage is unavailable. */ }
}

function assignedShopId(shops: PublicShop[], preferred: string | null): string | null {
  return shops.some((shop) => shop.id === preferred) ? preferred : shops[0]?.id ?? null;
}

function cachedAuth(): AuthMeResponse | null {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(AUTH_CACHE_PREFIX)) continue;
      const result = authMeResponseSchema.safeParse(JSON.parse(window.localStorage.getItem(key) ?? "null"));
      if (result.success) return result.data;
    }
  } catch { return null; }
  return null;
}

function saveAuth(value: AuthMeResponse): void {
  try { window.localStorage.setItem(authCacheKey(value.user.id), JSON.stringify(value)); } catch { /* Best-effort offline state. */ }
}

function clearAuthCaches(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(AUTH_CACHE_PREFIX) || key === "optical-pos-auth-state") window.localStorage.removeItem(key);
    }
  } catch { /* Best effort. */ }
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

      const [setupResult, sessionResult] = await Promise.allSettled([
        apiRequest<unknown>("/api/auth/setup"),
        apiRequest<unknown>("/api/auth/session")
      ]);

      if (cancelled) return;

      const setUnauthenticated = () => {
        setUser(null);
        setShops([]);
        setActiveShopIdState(null);
        clearAuthCaches();
        setSetupOpen(false);
      };

      const applyAuth = (me: AuthMeResponse) => {
        const previous = cachedAuth();
        if (previous && previous.user.id !== me.user.id) { clearPrivateCaches(); clearAuthCaches(); }
        saveAuth(me);
        setUser(me.user);
        setShops(me.shops);
        const nextShopId = assignedShopId(me.shops, storedShopId(me.user.id));
        setActiveShopIdState(nextShopId);
        saveShopId(me.user.id, nextShopId);
        setSetupOpen(false);
        setStatus("authenticated");
      };

      const applyCachedAuth = (cached: AuthMeResponse) => {
        setUser(cached.user);
        setShops(cached.shops);
        const nextShopId = assignedShopId(cached.shops, storedShopId(cached.user.id));
        setActiveShopIdState(nextShopId);
        saveShopId(cached.user.id, nextShopId);
        setSetupOpen(false);
        setStatus("authenticated");
      };

      if (sessionResult.status === "fulfilled") {
        const session = authSessionResponseSchema.parse(sessionResult.value);
        if (session.user) {
          const [meResult] = await Promise.allSettled([apiRequest<unknown>("/api/auth/me")]);
          if (meResult.status === "fulfilled") {
            applyAuth(validateMe(meResult.value));
            return;
          }
          const cached = cachedAuth();
          if (cached && meResult.reason instanceof TypeError && cached.user.id === session.user.id) {
            applyCachedAuth(cached);
            return;
          }
        } else {
          setUnauthenticated();
          if (setupResult.status === "fulfilled") {
            const setup = setupStatusSchema.parse(setupResult.value);
            setSetupOpen(setup.open);
            setStatus(setup.open ? "setup" : "unauthenticated");
          } else {
            setStatus("error");
            setError(errorMessage(setupResult.reason));
          }
          return;
        }
      }

      const cached = cachedAuth();
      if (cached && sessionResult.status === "rejected" && sessionResult.reason instanceof TypeError) {
        applyCachedAuth(cached);
        return;
      }

      setUnauthenticated();

      if (setupResult.status === "fulfilled") {
        const setup = setupStatusSchema.parse(setupResult.value);
        setSetupOpen(setup.open);
        setStatus(setup.open ? "setup" : "unauthenticated");
        return;
      }

      const isExpectedUnauthenticated = sessionResult.status === "rejected" && sessionResult.reason instanceof ApiError && sessionResult.reason.status === 401;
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
      clearPrivateCaches();
      clearAuthCaches();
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
      const previous = cachedAuth();
      if (previous && previous.user.id !== me.user.id) { clearPrivateCaches(); clearAuthCaches(); }
      saveAuth(me);
      setUser(me.user);
      setShops(me.shops);
      const nextShopId = assignedShopId(me.shops, storedShopId(me.user.id));
      setActiveShopIdState(nextShopId);
      saveShopId(me.user.id, nextShopId);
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
      clearPrivateCaches();
      clearAuthCaches();
      setStatus("unauthenticated");
      setSetupOpen(false);
      setIsBusy(false);
    }
  }

  function setActiveShopId(shopId: string): void {
    if (!shops.some((shop) => shop.id === shopId)) return;
    setActiveShopIdState(shopId);
    if (user) saveShopId(user.id, shopId);
  }

  async function refreshShops(): Promise<void> {
    const me = validateMe(await apiRequest<unknown>("/api/auth/me"));
    saveAuth(me);
    setUser(me.user);
    setShops(me.shops);
    const nextShopId = assignedShopId(me.shops, storedShopId(me.user.id) ?? activeShopId);
    setActiveShopIdState(nextShopId);
    saveShopId(me.user.id, nextShopId);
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
