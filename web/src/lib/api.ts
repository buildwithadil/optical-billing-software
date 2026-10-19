export interface ApiErrorPayload {
  error?: string;
  code?: string;
  fields?: Record<string, string>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.error ?? "Request failed");
    this.name = "ApiError";
    this.status = status;
    this.code = payload.code ?? "REQUEST_FAILED";
    this.fields = payload.fields;
  }
}

export function apiStatusMessage(status: number): string {
  if (status === 400) return "Fix highlighted fields.";
  if (status === 401) return "Session expired. Sign in again.";
  if (status === 403) return "You don't have access to this.";
  if (status === 404) return "Not found.";
  if (status === 409) return "Conflict. Reload and try again.";
  if (status === 422) return "Fix highlighted fields.";
  if (status === 429) return "Too many attempts. Try again in a few minutes.";
  if (status >= 500) return "Something went wrong. Try again.";
  return "Something went wrong. Try again.";
}

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return apiStatusMessage(error.status);
  if (error instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine)) return "No connection. Try again.";
  return "Something went wrong. Try again.";
}

function dispatchApiEvent(name: string, detail?: Record<string, unknown>): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(name, { detail }));
}

function isApiErrorPayload(value: unknown): value is ApiErrorPayload {
  return typeof value === "object" && value !== null;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");

  if (["POST", "PUT", "PATCH", "DELETE"].includes((init.method ?? "GET").toUpperCase())) {
    headers.set("X-Requested-With", "XMLHttpRequest");
    if (init.method?.toUpperCase() === "DELETE" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers
    });
  } catch (caught) {
    if (!(caught instanceof DOMException && caught.name === "AbortError")) dispatchApiEvent("optical-pos:network-error");
    throw caught;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown = null;
  if (response.headers.get("Content-Type")?.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && (!path.startsWith("/api/auth/") || path === "/api/auth/me")) dispatchApiEvent("optical-pos:session-expired");
    else dispatchApiEvent("optical-pos:api-error", { status: response.status, fields: isApiErrorPayload(payload) ? payload.fields : undefined });
    throw new ApiError(
      response.status,
      isApiErrorPayload(payload) ? payload : { error: "Request failed", code: "REQUEST_FAILED" }
    );
  }

  return payload as T;
}

export function jsonRequest<T>(path: string, method: "POST" | "PUT" | "PATCH", body: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

export function deleteRequest<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: "DELETE" });
}
