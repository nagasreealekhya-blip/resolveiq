import { NextRequest, NextResponse } from "next/server";
import { buildCsp, createNonce } from "./lib/csp";

export function middleware(req: NextRequest) {
  const nonce = createNonce();
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  // Next.js reads the nonce from the CSP request header and applies it to its own script tags.
  // The browser receives the policy in the response header below (enforced in production).
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  // Enforced in production by default (verified by the full E2E suite under enforcement).
  // CSP_ENFORCE=false opts back into report-only while attributing a new violation; development
  // stays report-only because the Next dev overlay relies on inline/eval scripts.
  const enforce = process.env.CSP_ENFORCE ? process.env.CSP_ENFORCE === "true" : process.env.NODE_ENV === "production";
  res.headers.set(enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only", csp);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
