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

  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers
  });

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
    if (response.status === 401 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new CustomEvent("optical-pos:session-expired"));
    }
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
