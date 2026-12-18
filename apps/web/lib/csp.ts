export const CSP_REPORT_PATH = "/api/csp-report";

/** Cryptographically secure, per-request nonce (Web Crypto; works in Edge middleware and Node). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Origin of the API so connect-src allows exactly that host (never a blanket http: in production). */
export function apiOrigin(apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1"): string {
  try { return new URL(apiUrl).origin; } catch { return "http://localhost:4000"; }
}

/**
 * Content-Security-Policy (enforced in production, report-only in development).
 * - script-src uses a per-request nonce + strict-dynamic: Next.js reads the nonce from the CSP
 *   request header and applies it to the scripts it renders.
 * - style-src keeps 'unsafe-inline' because Next/React emit inline style handling; this is scoped to
 *   styles (no script execution) and is documented as the remaining exception.
 * - Dev adds 'unsafe-eval' + localhost connect/ws for the Next dev overlay/HMR only.
 */
export function buildCsp(nonce: string, opts: { dev?: boolean; api?: string } = {}): string {
  const dev = opts.dev ?? process.env.NODE_ENV !== "production";
  const connect = ["'self'", apiOrigin(opts.api)];
  if (dev) connect.push("ws://localhost:*", "http://localhost:*");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join("; ");
}
