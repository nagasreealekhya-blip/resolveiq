import { NextRequest, NextResponse } from "next/server";
import { buildCsp, createNonce } from "./lib/csp";

export function middleware(req: NextRequest) {
  const nonce = createNonce();
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  // Next.js reads the nonce from the CSP request header and applies it to its own script tags.
  // The browser only receives the Report-Only header below, so nothing is enforced yet.
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  // Report-only by default; CSP_ENFORCE=true switches to an enforcing header once the
  // remaining reports are attributed (see docs/TRANSFORMATION_PLAN.md).
  const enforce = process.env.CSP_ENFORCE === "true";
  res.headers.set(enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only", csp);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
