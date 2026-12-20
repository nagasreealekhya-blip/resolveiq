import type { ApiError, Paged } from "@resolveiq/shared";
export type { ApiError, Paged };

export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// Endpoints where a 401 is a real answer (bad credentials / already signed out) and must not trigger a refresh loop.
const NO_REFRESH = ["/auth/login", "/auth/register", "/auth/refresh", "/auth/logout", "/auth/forgot-password", "/auth/reset-password"];
const canRefresh = (path: string) => !NO_REFRESH.some(p => path.startsWith(p));

// crypto.randomUUID needs a secure context; fall back to a random suffix elsewhere.
function newIdempotencyKey(): string {
  const c: any = typeof crypto !== "undefined" ? crypto : undefined;
  return c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// Single-flight refresh: concurrent 401s share one POST /auth/refresh instead of racing the rotating token.
let refreshInFlight: Promise<boolean> | null = null;
function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(API + "/auth/refresh", { method: "POST", credentials: "include" })
      .then(r => r.ok)
      .catch(() => false)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

// httpOnly cookies cannot be cleared from JS: after a failed refresh the session is effectively dead,
// so send the user to login (the login page replaces the stale cookies on the next successful sign-in).
function goToLogin() {
  if (typeof window !== "undefined" && !location.pathname.startsWith("/login")) location.href = "/login";
}

export async function api<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  // One key per POST call, reused by the 401-refresh replay below: the API's opt-in
  // idempotent endpoints then dedupe a retried request instead of executing it twice.
  // Routes without @Idempotent ignore the header.
  const idemKey = (opts.method || "").toUpperCase() === "POST" ? newIdempotencyKey() : null;
  const send = () => fetch(API + path, {
    ...opts,
    credentials: "include",
    headers: {
      ...(idemKey ? { "Idempotency-Key": idemKey } : {}),
      ...(opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(opts.headers || {}),
    },
  });
  let res = await send();
  // Retry only when the body can be replayed (our callers send JSON strings or FormData, never streams).
  const replayable = !opts.body || typeof opts.body === "string" || opts.body instanceof FormData || opts.body instanceof URLSearchParams;
  if (res.status === 401 && replayable && canRefresh(path) && await refreshSession()) {
    // Retried exactly once: a second 401 means the session is genuinely invalid.
    res = await send();
  }
  const text = await res.text(); let data: any; try { data = JSON.parse(text); } catch { data = text; }
  if (res.status === 401) goToLogin();
  if (!res.ok) throw new Error(data?.message?.join?.(", ") || data?.message || `Request failed (${res.status})`);
  return data;
}

export const post = (p: string, b: any) => api(p, { method: "POST", body: JSON.stringify(b) });
export const patch = (p: string, b: any) => api(p, { method: "PATCH", body: JSON.stringify(b) });
export const del = (p: string) => api(p, { method: "DELETE" });
export function useApiPath(path: string, deps: any[] = []) { return path; }
