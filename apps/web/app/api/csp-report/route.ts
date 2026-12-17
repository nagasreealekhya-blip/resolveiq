import { NextRequest, NextResponse } from "next/server";

const MAX_BYTES = 8 * 1024;

/** Keep only origin+path of a blocked URL: never persist query strings or full document URLs. */
function safeUri(v: unknown): string {
  const s = String(v || "");
  try { const u = new URL(s); return (u.origin + u.pathname).slice(0, 200); } catch { return s.slice(0, 200); }
}

/**
 * CSP report sink. Deliberately minimal: caps size, drops cookies/query strings/raw payloads,
 * logs only directive + sanitized URIs, and never echoes the report back.
 */
export async function POST(req: NextRequest) {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) return new NextResponse(null, { status: 413 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return new NextResponse(null, { status: 413 });
  try {
    const body = JSON.parse(text);
    const r = body["csp-report"] || body;
    const safe = {
      directive: String(r["violated-directive"] || r.effectiveDirective || "unknown").slice(0, 120),
      blocked: safeUri(r["blocked-uri"] || r.blockedURL),
      page: safeUri(r["document-uri"] || r.documentURL),
      source: safeUri(r["source-file"]),
      line: Number(r["line-number"]) || 0,
      column: Number(r["column-number"]) || 0,
      status: Number(r["status-code"]) || 0,
      disposition: String(r.disposition || body.type || "report").slice(0, 30),
    };
    console.warn("[csp-report]", JSON.stringify(safe));
    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 400 });
  }
}
