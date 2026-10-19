import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { apiErrorMessage, apiStatusMessage } from "../../lib/api";

export function Toast({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-token bg-fg px-4 py-3 text-sm text-bg" role="status">{children}{onDismiss ? <button className="min-h-8 px-2 underline" type="button" onClick={onDismiss}>Dismiss</button> : null}</div>;
}

interface ToastContextValue {
  show: (message: string) => void;
  showError: (error: unknown) => void;
  dismiss: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timeoutRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    setMessage(null);
  }, []);

  const show = useCallback((next: string) => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    setMessage(next);
    timeoutRef.current = window.setTimeout(() => { timeoutRef.current = null; setMessage(null); }, 3500);
  }, []);

  const showError = useCallback((error: unknown) => show(apiErrorMessage(error)), [show]);

  useEffect(() => {
    const onApiError = (event: Event) => {
      const detail = (event as CustomEvent<{ status?: number; fields?: Record<string, string> }>).detail ?? {};
      show(apiStatusMessage(detail.status ?? 500));
    };
    const onNetworkError = () => show("No connection. Try again.");
    const onSessionExpired = () => show("Session expired. Sign in again.");
    const onOffline = () => show("No connection. Try again.");
    window.addEventListener("optical-pos:api-error", onApiError);
    window.addEventListener("optical-pos:network-error", onNetworkError);
    window.addEventListener("optical-pos:session-expired", onSessionExpired);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("optical-pos:api-error", onApiError);
      window.removeEventListener("optical-pos:network-error", onNetworkError);
      window.removeEventListener("optical-pos:session-expired", onSessionExpired);
      window.removeEventListener("offline", onOffline);
    };
  }, [show]);

  const value = useMemo(() => ({ show, showError, dismiss }), [dismiss, show, showError]);
  return <ToastContext.Provider value={value}>{children}{message ? <Toast onDismiss={dismiss}>{message}</Toast> : null}</ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}
