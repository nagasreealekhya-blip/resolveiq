// Runtime API contract against a running, seeded API. Complements the static checks:
//   - every documented operation exists and enforces authentication (401 unauthenticated),
//   - every documented GET answers 2xx for an admin with a JSON payload,
//   - list responses follow the {data, meta} envelope policy (never a bare array),
//   - every successful login + GET response is validated at runtime against the
//     response schema declared for its operation in docs/openapi.json.
// It also reports how many operations declare a success response schema in OpenAPI
// (all 148 today; non-JSON endpoints use text/plain, text/event-stream or */*).
//
// Usage: node scripts/api-contract.mjs   (API must be running and seeded)
import { readFileSync } from "fs";
import { contentMatches, validateSchema } from "./lib/schema-validate.mjs";

const B = process.env.API || "http://localhost:4000/api/v1";
const spec = JSON.parse(readFileSync("docs/openapi.json", "utf8"));
const METHODS = ["get", "post", "patch", "put", "delete"];
const PLACEHOLDER = "00000000-0000-0000-0000-000000000000";
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@resolveiq.local", password: process.env.ADMIN_PASSWORD || "Admin@12345" };

// Routes that must answer without a session (mirrors the @Public() decorators).
const PUBLIC = new Set([
  "GET /health", "GET /health/live", "GET /health/ready", "GET /metrics",
  "POST /auth/register", "POST /auth/login", "POST /auth/refresh", "POST /auth/mfa/verify",
  "POST /auth/forgot-password", "POST /auth/reset-password",
]);

const operations = [];
for (const [specPath, item] of Object.entries(spec.paths))
  for (const method of METHODS)
    if (item[method]) operations.push({ method, path: specPath.replace(/^\/api\/v1/, ""), op: item[method], params: [...(item.parameters || []), ...(item[method].parameters || [])] });

/** The declared success response content (first 2xx with a schema) for an operation. */
const successMedia = op => {
  for (const [status, response] of Object.entries(op.responses || {})) {
    if (!/^2\d\d$/.test(status) || !response.content) continue;
    for (const [mediaType, media] of Object.entries(response.content)) {
      if (media?.schema && Object.keys(media.schema).length) return { status, mediaType, schema: media.schema };
    }
  }
  return null;
};
const schemaCount = operations.filter(({ op }) => !!successMedia(op)).length;
const jsonSchemaCount = operations.filter(({ op }) => successMedia(op)?.mediaType === "application/json").length;

let failures = 0;
const results = [];
const check = (ok, name, detail = "") => { if (!ok) failures++; results.push({ ok, name, detail }); };
let runtimeSchemaPass = 0, runtimeSchemaFail = 0;
const validateAgainstDeclared = (op, body, label) => {
  const contract = successMedia(op);
  if (!contract) {
    runtimeSchemaFail++;
    check(false, `schema ${label}`, "no success response schema declared");
    return;
  }
  const errors = validateSchema(contract.schema, body, spec);
  if (errors.length) {
    runtimeSchemaFail++;
    const shown = errors.slice(0, 4).join("; ") + (errors.length > 4 ? ` (+${errors.length - 4} more)` : "");
    check(false, `schema ${label}`, shown);
  } else {
    runtimeSchemaPass++;
  }
};

async function req(method, path, { cookie, body, stream } = {}) {
  const r = await fetch(B + path, {
    method: method.toUpperCase(),
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  // A long-lived SSE response never ends: check its headers and release the body.
  if (stream) { const contentType = r.headers.get("content-type") || ""; await r.body?.cancel().catch(() => {}); return { status: r.status, json: undefined, text: "", headers: r.headers, contentType }; }
  const text = await r.text();
  let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: r.status, json, text, headers: r.headers };
}
const cookieOf = res => (res.headers.get("set-cookie") || "").match(/[^,;]+=[^;,]+/g)?.filter(p => p.includes("_token")).join("; ") || "";
const concrete = path => path.replace(/\{[^}]+\}/g, PLACEHOLDER);

// ---------- 1. every documented operation exists and requires auth ----------
for (const { method, path } of operations) {
  const key = `${method.toUpperCase()} ${path}`;
  if (PUBLIC.has(key)) continue;
  const r = await req(method, concrete(path));
  check(r.status === 401, `auth ${method.toUpperCase()} ${path}`, `expected 401, got ${r.status}`);
}

// ---------- 2. authenticated GET contract ----------
const login = await req("POST", "/auth/login", { body: ADMIN });
const cookie = cookieOf(login);
check(login.status === 201 && !!cookie, "admin login", `status ${login.status}${cookie ? "" : " (no cookie)"}`);
const loginOp = spec.paths["/api/v1/auth/login"]?.post;
if (login.status >= 200 && login.status < 300 && login.json !== undefined) validateAgainstDeclared(loginOp, login.json, "POST /auth/login");

const ids = {};
if (cookie) {
  const lists = {
    incidents: "/incidents", users: "/users", teams: "/teams", "knowledge-base": "/knowledge-base",
    "service-catalog": "/service-catalog", workflows: "/workflows", "service-requests": "/service-requests",
    problems: "/problems", changes: "/changes", assets: "/assets", risks: "/risks",
    roles: "/roles", categories: "/categories", priorities: "/priorities",
  };
  for (const [name, path] of Object.entries(lists)) {
    const r = await req("GET", path + "?limit=1", { cookie });
    const first = r.json?.data?.[0];
    if (first?.id) ids[name] = first.id;
  }
  // An attachment id only exists if a seeded incident actually has one.
  if (ids.incidents) {
    const detail = await req("GET", `/incidents/${ids.incidents}`, { cookie });
    ids.attachments = detail.json?.attachments?.[0]?.id;
  }
}

const resolveParam = (name, path) => {
  if (name === "incidentId") return ids.incidents;
  if (name === "userId") return ids.users;
  if (name === "attId") return ids.attachments;
  const segment = path.split("/").filter(Boolean)[0]; // /<segment>/...
  return ids[segment];
};

let getPass = 0, getFail = 0, getSkip = 0;
const skips = [];
for (const { method, path, params, op } of operations.filter(o => o.method === "get")) {
  if (!cookie) { getSkip++; skips.push(`${path}: no session`); continue; }
  let target = path, reason = "";
  for (const prm of params.filter(p => p.in === "path")) {
    const value = resolveParam(prm.name, path);
    if (!value) { reason = `no fixture id for :${prm.name}`; break; }
    target = target.replace(`{${prm.name}}`, value);
  }
  const requiredQuery = params.filter(p => p.in === "query" && p.required).map(p => p.name);
  for (const q of requiredQuery) target += `${target.includes("?") ? "&" : "?"}${q}=20`;
  if (reason) { getSkip++; skips.push(`${path}: ${reason}`); continue; }

  const isDownload = /download$/.test(path);
  const isMetrics = path === "/metrics";
  const isStream = path === "/notifications/stream";
  const contract = successMedia(op);
  const r = await req("GET", target, { cookie, stream: isStream });
  if (isStream) {
    const contentType = r.contentType || "";
    const mediaOk = !!contract && contentMatches(contract.mediaType, contentType);
    if (r.status === 200 && /text\/event-stream/.test(contentType) && mediaOk) { getPass++; runtimeSchemaPass++; }
    else {
      getFail++; runtimeSchemaFail++;
      check(false, `GET ${path}`, `expected 200 text/event-stream matching declared schema media, got ${r.status} ${contentType}`);
    }
    continue;
  }
  if (r.status < 200 || r.status >= 300) {
    getFail++;
    check(false, `GET ${path}`, `expected 2xx, got ${r.status}`);
    continue;
  }
  if (isDownload) {
    const contentType = r.headers.get("content-type") || "";
    if (contract && contentMatches(contract.mediaType, contentType)) { getPass++; runtimeSchemaPass++; }
    else {
      getFail++; runtimeSchemaFail++;
      check(false, `GET ${path}`, `download content-type ${contentType || "(none)"} does not match declared ${contract?.mediaType || "(none)"}`);
    }
    continue;
  }
  if (isMetrics) {
    const contentType = r.headers.get("content-type") || "";
    const mediaOk = !!contract && contentMatches(contract.mediaType, contentType);
    if (/text\/plain/.test(contentType) && mediaOk) { getPass++; runtimeSchemaPass++; }
    else {
      getFail++; runtimeSchemaFail++;
      check(false, "GET /metrics content-type", `${contentType || "(none)"} (declared ${contract?.mediaType || "(none)"})`);
    }
    continue;
  }

  const issues = [];
  if (r.json === undefined) issues.push("response is not JSON");
  if (Array.isArray(r.json)) issues.push("bare array: list endpoints must use the {data, meta} envelope");
  if (r.json && typeof r.json === "object" && Array.isArray(r.json.data)) {
    const m = r.json.meta;
    if (!m || !["total", "page", "limit", "totalPages"].every(k => typeof m[k] === "number")) issues.push("list envelope without numeric meta{total,page,limit,totalPages}");
  }
  if (!contract || contract.mediaType !== "application/json") {
    issues.push("no declared JSON success response schema");
    runtimeSchemaFail++;
  } else if (r.json !== undefined) {
    const errors = validateSchema(contract.schema, r.json, spec);
    if (errors.length) {
      runtimeSchemaFail++;
      const shown = errors.slice(0, 4).join("; ") + (errors.length > 4 ? ` (+${errors.length - 4} more)` : "");
      issues.push(`response schema mismatch: ${shown}`);
    } else runtimeSchemaPass++;
  }
  if (issues.length) { getFail++; check(false, `GET ${path}`, issues.join("; ")); }
  else getPass++;
}

// ---------- summary ----------
const authChecks = results.filter(r => r.name.startsWith("auth "));
const authFailed = authChecks.filter(r => !r.ok);
for (const r of results.filter(r => !r.ok)) console.log(`FAIL ${r.name} ${r.detail}`);
if (skips.length) for (const s of skips) console.log(`SKIP ${s}`);
console.log(`\nAuth enforcement: ${authChecks.length - authFailed.length}/${authChecks.length} documented protected operations answered 401 unauthenticated`);
console.log(`GET contract: ${getPass} passed, ${getFail} failed, ${getSkip} skipped`);
console.log(`Response schemas declared in OpenAPI: ${schemaCount}/${operations.length} operations (${jsonSchemaCount} JSON, ${schemaCount - jsonSchemaCount} text/event-stream/plain/binary)`);
console.log(`Response schema runtime validation: ${runtimeSchemaPass} passed, ${runtimeSchemaFail} failed (login + successful GET responses)`);
console.log(failures ? `API CONTRACT FAIL (${failures} failure${failures === 1 ? "" : "s"})` : "API CONTRACT PASS");
process.exitCode = failures ? 1 : 0;
