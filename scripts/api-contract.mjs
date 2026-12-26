// Runtime API contract against a running, seeded API. Complements the static checks:
//   - every documented operation exists and enforces authentication (401 unauthenticated),
//   - every documented GET answers 2xx for an admin with a JSON payload,
//   - list responses follow the {data, meta} envelope policy (never a bare array),
//   - every successful login, fixture write and GET response is validated at runtime
//     against the response schema declared for its operation in docs/openapi.json,
//   - request payloads used for login + write fixtures are checked against the
//     declared request schema; temporary fixtures cover every path id the GET pass
//     needs and are deleted afterwards (zero skips are allowed),
//   - every documented non-GET operation's success path is executed (write-path
//     sweep with chained temporary fixtures), and each executed step's request
//     body and success response are validated against the declared schemas;
//     the admin profile rename used by the sweep is captured before the patch
//     and restored in the cleanup pass (the sweep may share its database with
//     later CI steps such as the Playwright matrix),
//   - every documented JSON request body rejects an unknown field with 400 and every
//     request body with required fields rejects an empty object with 400 (no side effects).
// It also reports how many operations declare response/request schemas in OpenAPI
// (all 148 operations declare a success response schema).
//
// Usage: node scripts/api-contract.mjs   (API must be running and seeded)
import { readFileSync } from "fs";
import crypto from "node:crypto";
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
// Failures print immediately: a mid-run crash must not lose the evidence of what already failed.
const check = (ok, name, detail = "") => { if (!ok) { failures++; console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } results.push({ ok, name, detail }); };
let runtimeSchemaPass = 0, runtimeSchemaFail = 0;
let requestSchemaPass = 0, requestSchemaFail = 0;

// Abort diagnostics: an unhandled error (e.g. a socket-level fetch failure) otherwise kills
// the run silently because results are only printed in the final summary.
const dumpProgress = (err) => {
  const failed = results.filter((r) => !r.ok);
  console.error(`[api-contract] aborted: ${err?.stack || err}`);
  console.error(`[api-contract] checks recorded before abort: ${results.length} (${failed.length} failed)`);
  console.error(`[api-contract] runtime schema pass/fail so far: ${runtimeSchemaPass}/${runtimeSchemaFail}; request schema pass/fail so far: ${requestSchemaPass}/${requestSchemaFail}`);
};
process.on("uncaughtException", (err) => { dumpProgress(err); process.exit(1); });
process.on("unhandledRejection", (err) => { dumpProgress(err); process.exit(1); });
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
const requestSchemaFor = op => {
  const media = op?.requestBody?.content || {};
  for (const [mediaType, entry] of Object.entries(media)) {
    if (entry?.schema && contentMatches(mediaType, "application/json")) return { mediaType, schema: entry.schema };
  }
  return null;
};
const validateRequestAgainstDeclared = (op, body, label) => {
  const contract = requestSchemaFor(op);
  if (!contract) {
    requestSchemaFail++;
    check(false, `request schema ${label}`, "no JSON request schema declared");
    return;
  }
  const errors = validateSchema(contract.schema, body, spec);
  if (errors.length) {
    requestSchemaFail++;
    const shown = errors.slice(0, 4).join("; ") + (errors.length > 4 ? ` (+${errors.length - 4} more)` : "");
    check(false, `request schema ${label}`, shown);
  } else {
    requestSchemaPass++;
  }
};

async function req(method, path, { cookie, body, stream, form, headers: extraHeaders } = {}) {
  // Connection: close is deliberate: the write sweep includes TOTP window waits
  // (up to 30s, replay protection), which leave pooled keep-alive sockets idle
  // beyond Express's 5s keepAliveTimeout; the server closes them and reusing one
  // for a POST then fails with "other side closed" (observed in CI run
  // 51925109392 at POST /auth/mfa/verify while the API process stayed alive).
  // Per-request connections make the stale-socket race unreachable; the cost is
  // negligible for a few hundred localhost requests.
  const headers = { "Connection": "close", ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(extraHeaders || {}) };
  const r = await fetch(B + path, {
    method: method.toUpperCase(),
    headers,
    body: form || (body ? JSON.stringify(body) : undefined),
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
const loginOp = spec.paths["/api/v1/auth/login"]?.post;
validateRequestAgainstDeclared(loginOp, ADMIN, "POST /auth/login");
const login = await req("POST", "/auth/login", { body: ADMIN });
const cookie = cookieOf(login);
const adminId = (login.json?.user || login.json)?.id;
check(login.status === 201 && !!cookie, "admin login", `status ${login.status}${cookie ? "" : " (no cookie)"}`);
if (login.status >= 200 && login.status < 300 && login.json !== undefined) validateAgainstDeclared(loginOp, login.json, "POST /auth/login");

const ids = {};
const cleanup = [];
const stamp = `${Date.now()}-${process.pid}`;
if (cookie) {
  const lists = {
    incidents: "/incidents", users: "/users", teams: "/teams", "knowledge-base": "/knowledge-base",
    "service-catalog": "/service-catalog", workflows: "/workflows", "service-requests": "/service-requests",
    problems: "/problems", changes: "/changes", assets: "/assets", risks: "/risks",
    roles: "/roles", categories: "/categories", priorities: "/priorities",
  };
  const createFixture = async (label, path, body, idKey) => {
    const op = spec.paths["/api/v1" + path]?.post;
    if (!op) { check(false, `fixture ${label}`, `no documented POST ${path}`); return undefined; }
    validateRequestAgainstDeclared(op, body, `POST ${path}`);
    const r = await req("POST", path, { cookie, body });
    const ok = r.status >= 200 && r.status < 300 && typeof r.json?.id === "string";
    check(ok, `fixture ${label}`, `status ${r.status}${ok ? "" : " " + (r.text || "").slice(0, 200)}`);
    if (!ok) return undefined;
    validateAgainstDeclared(op, r.json, `POST ${path}`);
    if (idKey) ids[idKey] = r.json.id;
    return r.json;
  };

  for (const [name, path] of Object.entries(lists)) {
    const r = await req("GET", path + "?limit=1", { cookie });
    const first = r.json?.data?.[0];
    if (first?.id) ids[name] = first.id;
  }
  if (ids.incidents) {
    const detail = await req("GET", `/incidents/${ids.incidents}`, { cookie });
    ids.attachments = detail.json?.attachments?.[0]?.id;
  }
  // Temporary fixtures cover every path id the GET pass needs (workflow, asset,
  // risk, incident attachment). They are created through the public API, validated
  // against the declared request/response schemas, and deleted in the cleanup pass.
  if (!ids.workflows) {
    const wf = await createFixture("workflow", "/workflows", {
      name: `contract-fixture-${stamp}`, trigger: "incident.created",
      actions: [{ type: "audit_event", params: { message: "contract fixture" } }], enabled: false,
    }, "workflows");
    if (wf?.id) cleanup.push(["DELETE", `/workflows/${wf.id}`]);
  }
  if (!ids.assets) {
    const asset = await createFixture("asset", "/assets", { name: `contract-fixture-asset-${stamp}` }, "assets");
    if (asset?.id) cleanup.push(["DELETE", `/assets/${asset.id}`]);
  }
  if (!ids.risks) {
    const risk = await createFixture("risk", "/risks", { title: `contract-fixture-risk-${stamp}` }, "risks");
    if (risk?.id) cleanup.push(["DELETE", `/risks/${risk.id}`]);
  }
  if (!ids.attachments) {
    const inc = await createFixture("incident+attachment", "/incidents", {
      title: `contract-fixture-${stamp}`, description: "Temporary runtime-contract fixture",
    });
    if (inc?.id) {
      ids.contractIncident = inc.id;
      cleanup.push(["DELETE", `/incidents/${inc.id}`]);
      const uploadOp = spec.paths["/api/v1/incidents/{id}/attachments"]?.post;
      const form = new FormData();
      form.append("file", new Blob(["contract fixture\n"], { type: "text/plain" }), "contract-fixture.txt");
      const up = await req("POST", `/incidents/${inc.id}/attachments`, { cookie, form });
      const uploaded = up.status >= 200 && up.status < 300 && typeof up.json?.id === "string";
      check(uploaded, "fixture attachment", `status ${up.status}${uploaded ? "" : " " + (up.text || "").slice(0, 200)}`);
      if (uploaded) {
        validateAgainstDeclared(uploadOp, up.json, "POST /incidents/{id}/attachments");
        ids.attachments = up.json.id;
        ids.incidents = inc.id; // the download path pairs this incident with its attachment
      }
    }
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
// A skipped operation means the contract did not actually validate that path.
if (getSkip > 0) check(false, "GET contract fixtures", `${getSkip} operation(s) skipped: ${skips.join("; ")}`);

// ---------- 3. write-path sweep: success path of every documented mutating operation ----------
// Every documented non-GET operation is now executed with a valid payload, chained
// through temporary fixtures. Each step's request body and success response are
// validated against the schemas declared in docs/openapi.json.
const coveredWriteOps = new Set();
const ctx = {};
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(s) {
  let bits = 0, value = 0; const out = [];
  for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0); buf.writeUInt32BE(counter >>> 0, 4);
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  return String((((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]) % 1e6).padStart(6, "0");
}
let lastTotpCounter = -1;
const nextTotp = (secret) => {
  let c = Math.floor(Date.now() / 1000 / 30);
  if (c <= lastTotpCounter) {
    // TOTP replay protection requires a strictly newer time step; wait for the next window.
    const wait = (c + 1) * 30000 - Date.now();
    if (wait > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    c = Math.floor(Date.now() / 1000 / 30);
  }
  lastTotpCounter = c;
  return totp(secret, c);
};

const wstep = async (method, pathTemplate, opts = {}) => {
  const { body, headers = {}, ids } = opts;
  const wCookie = opts.cookie || cookie;
  let target = pathTemplate;
  if (ids) target = target.replace(/\{([^}]+)\}/g, (m, n) => ids[n] || PLACEHOLDER);
  else target = target.replace(/\{([^}]+)\}/g, (m, n) => ctx[n] || PLACEHOLDER);
  const op = spec.paths["/api/v1" + pathTemplate]?.[method.toLowerCase()];
  if (!op) { check(false, `write ${method} ${pathTemplate}`, "operation not documented"); return null; }
  if (body !== undefined && op.requestBody?.content?.["application/json"]) {
    validateRequestAgainstDeclared(op, body, `write ${method} ${pathTemplate}`);
  }
  const r = await req(method, target, { cookie: wCookie, body, headers });
  if (!(r.status >= 200 && r.status < 300)) {
    check(false, `write ${method} ${pathTemplate}`, `status ${r.status}: ${(r.text || "").slice(0, 200)}`);
    return null;
  }
  validateAgainstDeclared(op, r.json, `write ${method} ${pathTemplate}`);
  coveredWriteOps.add(`${method.toUpperCase()} ${pathTemplate}`);
  return r.json;
};
const loginAs = async (email, password) => {
  const r = await req("POST", "/auth/login", { body: { email, password } });
  if (r.status >= 200 && r.status < 300) return cookieOf(r);
  check(false, `login ${email}`, `status ${r.status}`);
  return null;
};
const must = (cond, label, detail = "") => { if (!cond) { for (const r of results) if (!r.ok) console.log(`FAIL ${r.name} ${r.detail}`); throw new Error(`MUST FAIL: ${label} ${detail}`); } };

// probe users
const stampW = `${Date.now()}-${process.pid}`;
const probe1res = await wstep("POST", "/users", { body: { email: `probe1-${stampW}@contract.invalid`, firstName: "Probe", lastName: "One", password: "Contract-Pw-1", roles: [] } });
must(probe1res?.id, "POST /users (probe1)", "create failed");
ctx.probe1 = probe1res.id;
await wstep("PATCH", "/users/{id}", { body: { firstName: "Probe One Updated" }, ids: { id: ctx.probe1 } });
const probe2res = await wstep("POST", "/auth/register", { body: { firstName: "Probe", lastName: "Two", email: `probe2-${stampW}@contract.invalid`, password: "Contract-Pw-2" } });
must(probe2res?.user?.id, "POST /auth/register (probe2)", "create failed");
ctx.probe2 = probe2res.user.id;
const probe2Email = probe2res.user.email;

// admin self-profile patch. Capture the seeded name first: in CI this sweep
// shares its database with the Playwright matrix, and the rename is a
// persistent change to a seeded user that the fixture cleanup cannot delete
// (observed 2026-12-26: "Contract Admin Admin" broke the asset-register test's
// /system admin/i assertion in all three browsers).
const meBefore = await req("GET", "/auth/me", { cookie });
const adminFirstName = (meBefore.json?.user ?? meBefore.json)?.firstName;
must(adminFirstName, "GET /auth/me (capture admin name)", `status ${meBefore.status}`);
await wstep("PATCH", "/auth/me/profile", { body: { firstName: "Contract Admin" } });

// probe1 password change
let c1 = await loginAs(probe1res.email, "Contract-Pw-1");
must(c1, "login probe1", "no cookie");
await wstep("POST", "/auth/change-password", { cookie: c1, body: { currentPassword: "Contract-Pw-1", newPassword: "Contract-Pw-1b" } });
c1 = await loginAs(probe1res.email, "Contract-Pw-1b");
must(c1, "login probe1 (new password)", "no cookie");

// probe1 MFA lifecycle: enroll -> activate -> verify login -> regenerate -> verify again
const enroll1 = await wstep("POST", "/auth/mfa/enroll", { cookie: c1, body: { password: "Contract-Pw-1b" } });
must(enroll1?.otpauthUri, "POST /auth/mfa/enroll", "no otpauthUri");
const m1 = /secret=([A-Z2-7]+)/.exec(enroll1.otpauthUri);
must(m1, "POST /auth/mfa/enroll", "secret missing from otpauthUri");
const secret1 = m1[1];
await wstep("POST", "/auth/mfa/activate", { cookie: c1, body: { code: nextTotp(secret1) } });
const lc1 = await req("POST", "/auth/login", { body: { email: probe1res.email, password: "Contract-Pw-1b" } });
must(lc1?.json?.challengeToken, "POST /auth/login (challenge)", `status ${lc1.status}: ${(lc1.text || "").slice(0, 120)}`);
const v1 = await req("POST", "/auth/mfa/verify", { body: { challengeToken: lc1.json.challengeToken, code: nextTotp(secret1) } });
c1 = cookieOf(v1);
must(c1, "POST /auth/mfa/verify", `no cookie (status ${v1.status}: ${(v1.text || "").slice(0, 200)})`);
coveredWriteOps.add("POST /auth/mfa/verify");
await wstep("POST", "/auth/mfa/recovery-codes/regenerate", { cookie: c1, body: { password: "Contract-Pw-1b", code: nextTotp(secret1) } });
const lc1b = await req("POST", "/auth/login", { body: { email: probe1res.email, password: "Contract-Pw-1b" } });
must(lc1b?.json?.challengeToken, "POST /auth/login (challenge 2)", `status ${lc1b.status}`);
const v1b = await req("POST", "/auth/mfa/verify", { body: { challengeToken: lc1b.json.challengeToken, code: nextTotp(secret1) } });
c1 = cookieOf(v1b);
must(c1, "POST /auth/mfa/verify (2)", `no cookie (status ${v1b.status}: ${(v1b.text || "").slice(0, 200)})`);
coveredWriteOps.add("POST /auth/mfa/verify");

// admin step-up + POST /users/{id}/mfa/reset (probe1 still has MFA enabled)
const su = await wstep("POST", "/auth/step-up", { body: { password: ADMIN.password } });
must(su?.stepUpToken, "POST /auth/step-up", "no stepUpToken");
await wstep("POST", "/users/{id}/mfa/reset", { headers: { "x-step-up-token": su.stepUpToken }, ids: { id: ctx.probe1 } });
c1 = await loginAs(probe1res.email, "Contract-Pw-1b");
must(c1, "login probe1 after MFA reset", "no cookie");

// probe1 disable path: enroll -> activate -> verify -> disable
const enroll2 = await wstep("POST", "/auth/mfa/enroll", { cookie: c1, body: { password: "Contract-Pw-1b" } });
must(enroll2?.otpauthUri, "POST /auth/mfa/enroll (2)", "no otpauthUri");
const m2 = /secret=([A-Z2-7]+)/.exec(enroll2.otpauthUri);
const secret2 = m2?.[1];
must(secret2, "POST /auth/mfa/enroll (2)", "secret missing");
await wstep("POST", "/auth/mfa/activate", { cookie: c1, body: { code: nextTotp(secret2) } });
const lc2 = await req("POST", "/auth/login", { body: { email: probe1res.email, password: "Contract-Pw-1b" } });
must(lc2?.json?.challengeToken, "POST /auth/login (challenge 3)", `status ${lc2.status}`);
const v2 = await req("POST", "/auth/mfa/verify", { body: { challengeToken: lc2.json.challengeToken, code: nextTotp(secret2) } });
c1 = cookieOf(v2);
must(c1, "POST /auth/mfa/verify (3)", "no cookie");
await wstep("POST", "/auth/mfa/disable", { cookie: c1, body: { password: "Contract-Pw-1b", code: nextTotp(secret2) } });
c1 = await loginAs(probe1res.email, "Contract-Pw-1b");
must(c1, "login probe1 after MFA disable", "no cookie");

// POST /auth/refresh (rotates the probe session cookies)
const refreshOp = spec.paths["/api/v1/auth/refresh"]?.post;
const refreshRes = await req("POST", "/auth/refresh", { cookie: c1 });
if (!(refreshRes.status >= 200 && refreshRes.status < 300)) { check(false, "POST /auth/refresh", `status ${refreshRes.status}`); process.exit(1); }
validateAgainstDeclared(refreshOp, refreshRes.json, "POST /auth/refresh");
coveredWriteOps.add("POST /auth/refresh");
c1 = cookieOf(refreshRes);

// probe1 logout, then revoke-all (needs a live session)
await wstep("POST", "/auth/logout", { cookie: c1 });
c1 = await loginAs(probe1res.email, "Contract-Pw-1b");
must(c1, "login probe1 (for revoke-all)", "no cookie");
await wstep("POST", "/auth/sessions/revoke-all", { cookie: c1 });

// probe2 forgot/reset
const forgot = await req("POST", "/auth/forgot-password", { body: { email: probe2Email } });
must(forgot?.json?.resetToken, "POST /auth/forgot-password", `status ${forgot.status}: ${(forgot.text || "").slice(0, 120)}`);
coveredWriteOps.add("POST /auth/forgot-password");
await wstep("POST", "/auth/reset-password", { body: { token: forgot.json.resetToken, password: "Contract-Pw-2b" } });
const c2 = await loginAs(probe2Email, "Contract-Pw-2b");
must(c2, "login probe2 (reset password)", "no cookie");

// teams: create -> patch -> add member -> remove member -> delete
const team = await wstep("POST", "/teams", { body: { name: `contract-team-${stampW}`, description: "contract team" } });
must(team?.id, "POST /teams", "create failed");
if (team?.id) {
  await wstep("PATCH", "/teams/{id}", { body: { description: "contract team" }, ids: { id: team.id } });
  await wstep("POST", "/teams/{id}/members", { body: { userId: ctx.probe1, roleInTeam: "MEMBER" }, ids: { id: team.id } });
  await wstep("DELETE", "/teams/{id}/members/{userId}", { ids: { id: team.id, userId: ctx.probe1 } });
  await wstep("DELETE", "/teams/{id}", { ids: { id: team.id } });
}

// permissions + roles
const perm = await wstep("POST", "/permissions", { body: { code: `contract:perm-${stampW}`, description: "contract probe permission", resource: "Contract" } });
must(perm?.id, "POST /permissions", "create failed");
must(perm?.code, "POST /permissions", "response has no code");
const role = await wstep("POST", "/roles", { body: { name: `contract-role-${stampW}` } });
must(role?.id, "POST /roles", "create failed");
if (role?.id) {
  await wstep("PATCH", "/roles/{id}/permissions", { body: { codes: [perm.code] }, ids: { id: role.id } });
  await wstep("DELETE", "/roles/{id}", { ids: { id: role.id } });
}
// permissions row has no delete endpoint; it is left on the throwaway DB (documented).

// categories / priorities
const cat = await wstep("POST", "/categories", { body: { name: `contract-cat-${stampW}`, description: "d", color: "#fff" } });
must(cat?.id, "POST /categories", "create failed");
if (cat?.id) {
  await wstep("PATCH", "/categories/{id}", { body: { description: "contract cat" }, ids: { id: cat.id } });
  await wstep("DELETE", "/categories/{id}", { ids: { id: cat.id } });
}
const prioList = await req("GET", "/priorities?limit=100", { cookie });
const usedPrioLevels = new Set((prioList.json?.data || []).map(p => p.level));
let prioLevel = 1; while (usedPrioLevels.has(prioLevel)) prioLevel++;
const prio = await wstep("POST", "/priorities", { body: { name: `Contract Prio ${stampW}`, level: prioLevel, responseMinutes: 30, resolutionMinutes: 60 } });
must(prio?.id, "POST /priorities", "create failed");
if (prio?.id) {
  await wstep("PATCH", "/priorities/{id}", { body: { responseMinutes: 45 }, ids: { id: prio.id } });
  await wstep("DELETE", "/priorities/{id}", { ids: { id: prio.id } });
}

// workflows
const wf = await wstep("POST", "/workflows", { body: { name: `contract-wf-${stampW}`, trigger: "incident.created", actions: [{ type: "audit_event", params: { message: "contract" } }] } });
must(wf?.id, "POST /workflows", "create failed");
if (wf?.id) {
  await wstep("PATCH", "/workflows/{id}", { body: { description: "contract wf" }, ids: { id: wf.id } });
  await wstep("DELETE", "/workflows/{id}", { ids: { id: wf.id } });
}

// service-catalog
const svc = await wstep("POST", "/service-catalog", { body: { name: `contract-svc-${stampW}`, category: "General", defaultPriority: "MEDIUM", requiresApproval: false } });
must(svc?.id, "POST /service-catalog", "create failed");
if (svc?.id) {
  await wstep("PATCH", "/service-catalog/{id}", { body: { description: "contract svc" }, ids: { id: svc.id } });
  await wstep("DELETE", "/service-catalog/{id}", { ids: { id: svc.id } });
}

// sla policy + holiday
const pol = await wstep("POST", "/sla/policies", { body: { name: `contract policy ${stampW}`, priority: "MEDIUM", responseMinutes: 30, resolutionMinutes: 60, businessHoursOnly: false, timezone: "UTC", isActive: true } });
must(pol?.id, "POST /sla/policies", "create failed");
if (pol?.id) {
  await wstep("PATCH", "/sla/policies/{id}", { body: { name: "contract policy 2" }, ids: { id: pol.id } });
  await wstep("DELETE", "/sla/policies/{id}", { ids: { id: pol.id } });
}
const hol = await wstep("POST", "/sla/holidays", { body: { date: "2030-06-15", name: "contract holiday", region: "IN" } });
must(hol?.id, "POST /sla/holidays", "create failed");
if (hol?.id) {
  await wstep("PATCH", "/sla/holidays/{id}", { body: { name: "contract holiday 2" }, ids: { id: hol.id } });
  await wstep("DELETE", "/sla/holidays/{id}", { ids: { id: hol.id } });
}

// knowledge-base: category (no delete endpoint) + article + patch + feedback + delete
const kbc = await wstep("POST", "/knowledge-base/categories", { body: { name: `contract-kbc-${stampW}` } });
must(kbc?.id, "POST /knowledge-base/categories", "create failed");
if (kbc?.id) {
  const art = await wstep("POST", "/knowledge-base", { body: { title: `contract kb ${stampW}`, body: "contract body", categoryId: kbc.id, status: "DRAFT" } });
  must(art?.id, "POST /knowledge-base", "create failed");
  if (art?.id) {
    await wstep("PATCH", "/knowledge-base/{id}", { body: { status: "PUBLISHED" }, ids: { id: art.id } });
    await wstep("POST", "/knowledge-base/{id}/feedback", { body: { helpful: true }, ids: { id: art.id } });
    await wstep("DELETE", "/knowledge-base/{id}", { ids: { id: art.id } });
  }
}

// problem
const prob = await wstep("POST", "/problems", { body: { title: `contract problem ${stampW}`, description: "contract problem", status: "OPEN" } });
must(prob?.id, "POST /problems", "create failed");
if (prob?.id) {
  await wstep("PATCH", "/problems/{id}", { body: { title: "contract problem 2" }, ids: { id: prob.id } });
  await wstep("DELETE", "/problems/{id}", { ids: { id: prob.id } });
}

// risk
const risk = await wstep("POST", "/risks", { body: { title: `contract risk ${stampW}`, likelihood: 2, impactScore: 2 } });
must(risk?.id, "POST /risks", "create failed");
if (risk?.id) {
  await wstep("PATCH", "/risks/{id}", { body: { likelihood: 3 }, ids: { id: risk.id } });
  await wstep("DELETE", "/risks/{id}", { ids: { id: risk.id } });
}

// asset
const asset = await wstep("POST", "/assets", { body: { name: `contract asset ${stampW}` } });
must(asset?.id, "POST /assets", "create failed");
if (asset?.id) {
  await wstep("PATCH", "/assets/{id}", { body: { name: "contract asset 2" }, ids: { id: asset.id } });
  await wstep("DELETE", "/assets/{id}", { ids: { id: asset.id } });
}

// incident lifecycle
const inc = await wstep("POST", "/incidents", { body: { title: `contract incident ${stampW}`, description: "contract", priority: "LOW", urgency: "LOW", impact: "LOW" } });
must(inc?.id, "POST /incidents", "create failed");
if (inc?.id) {
  await wstep("PATCH", "/incidents/{id}", { body: { priority: "HIGH" }, ids: { id: inc.id } });
  await wstep("PATCH", "/incidents/{id}/assign", { body: { assigneeId: ctx.probe1 }, ids: { id: inc.id } });
  await wstep("PATCH", "/incidents/{id}/status", { body: { status: "IN_PROGRESS" }, ids: { id: inc.id } });
  await wstep("PATCH", "/incidents/{id}/status", { body: { status: "RESOLVED" }, ids: { id: inc.id } });
  await wstep("PATCH", "/incidents/{id}/status", { body: { status: "CLOSED" }, ids: { id: inc.id } });
  await wstep("POST", "/incidents/{id}/escalate", { ids: { id: inc.id } });
  await wstep("POST", "/incidents/{id}/comments", { body: { body: "contract comment" }, ids: { id: inc.id } });
  await wstep("POST", "/sla/recalculate/{incidentId}", { ids: { incidentId: inc.id } });
  await wstep("DELETE", "/incidents/{id}", { ids: { id: inc.id } });
}

// service-request with approval, then patch + delete
const mgrRes = await wstep("POST", "/users", { body: { email: `mgr-${stampW}@contract.invalid`, firstName: "Mgr", lastName: "Probe", password: "Contract-Pw-1", roles: ["MANAGER"] } });
must(mgrRes?.id, "POST /users (mgr)", "create failed");
const sr = await wstep("POST", "/service-requests", { body: { title: `contract sr ${stampW}`, description: "contract", category: "General", approverId: mgrRes.id } });
must(sr?.id, "POST /service-requests", "create failed");
if (sr?.id) {
  await wstep("POST", "/service-requests/{id}/approve", { cookie, body: { action: "approve", comment: "approved in test" }, ids: { id: sr.id } });
  await wstep("PATCH", "/service-requests/{id}", { cookie, body: { fulfillmentNotes: "contract fulfilled" }, ids: { id: sr.id } });
  await wstep("DELETE", "/service-requests/{id}", { ids: { id: sr.id } });
}

// change with approval, then patch + delete
const ch = await wstep("POST", "/changes", { body: { title: `contract change ${stampW}`, description: "contract", approverIds: [mgrRes.id] } });
must(ch?.id, "POST /changes", "create failed");
if (ch?.id) {
  // Separation of duties: the requester (admin) cannot approve their own change; the designated approver must.
  const mgrCookie = await loginAs(`mgr-${stampW}@contract.invalid`, "Contract-Pw-1");
  must(mgrCookie, "login mgr (change approver)", "no cookie");
  await wstep("POST", "/changes/{id}/approve", { cookie: mgrCookie, body: { action: "approve", comment: "ok" }, ids: { id: ch.id } });
  await wstep("PATCH", "/changes/{id}", { body: { risk: "HIGH" }, ids: { id: ch.id } });
  await wstep("DELETE", "/changes/{id}", { ids: { id: ch.id } });
}

// ai: classify (captures prediction), feedback, recommendations, summarize, chat, route
const cls = await wstep("POST", "/ai/classify", { body: { text: `contract classify ${stampW}` } });
must(cls?.id, "POST /ai/classify", "create failed");
if (cls?.id) {
  await wstep("PATCH", "/ai/predictions/{id}/feedback", { body: { accept: true }, ids: { id: cls.id } });
}
await wstep("POST", "/ai/recommendations", { body: { text: "network outage on the gateway" } });
await wstep("POST", "/ai/summarize", { body: { text: "The gateway is down because of an outage." } });
await wstep("POST", "/ai/chat", { body: { text: "help me with this" } });
await wstep("POST", "/ai/route", { body: { text: "network outage" } });

// service-scorecards snapshot (no delete endpoint; throwaway DB)
await wstep("POST", "/service-scorecards/snapshot", { body: { days: 30 } });

// notifications: find one, read it, delete it, read-all, set preferences
const notifList = await req("GET", "/notifications?limit=1", { cookie });
const notifId = notifList?.json?.data?.[0]?.id;
if (notifId) {
  await wstep("PATCH", "/notifications/{id}/read", { ids: { id: notifId } });
  await wstep("DELETE", "/notifications/{id}", { ids: { id: notifId } });
}
await wstep("PATCH", "/notifications/read-all");
await wstep("PATCH", "/notifications/preferences", { body: { inApp: true, email: true, preferences: {} } });

// probe user deletions (cleanup)
cleanup.push(["DELETE", `/users/${ctx.probe1}`]);
cleanup.push(["DELETE", `/users/${ctx.probe2}`]);
if (mgrRes?.id) cleanup.push(["DELETE", `/users/${mgrRes.id}`]);

// write-path coverage: every documented non-GET operation must have run, except the
// fixture/cleanup operations covered earlier in the script.
const preCovered = new Set([
  "POST /auth/login",
  "POST /workflows", "POST /assets", "POST /risks", "POST /incidents",
  "POST /incidents/{id}/attachments",
  "DELETE /workflows/{id}", "DELETE /assets/{id}", "DELETE /risks/{id}", "DELETE /incidents/{id}",
  "DELETE /users/{id}", // probe users are deleted in the cleanup pass
]);
const expectedOps = new Set(operations.filter(o => o.method !== "get").map(o => `${o.method.toUpperCase()} ${o.path}`));
const missingOps = [...expectedOps].filter(k => !preCovered.has(k) && !coveredWriteOps.has(k));
if (missingOps.length) check(false, "write-path coverage", `operations never exercised with a success response: ${missingOps.join(", ")}`);

// ---------- 4. request-validation sweep over every documented JSON request body ----------
// Sends only payloads guaranteed to fail validation, so no business state is written:
// an unknown field (forbidNonWhitelisted) and, when the schema declares required fields,
// an empty object. Every such request must be rejected with 400, never accepted or 500.
const derefSchema = (schema, depth = 0) => {
  if (!schema || typeof schema !== "object" || depth > 8) return schema || {};
  if (typeof schema.$ref === "string") {
    const m = /^#\/components\/schemas\/(.+)$/.exec(schema.$ref);
    if (m && spec.components?.schemas?.[m[1]]) return derefSchema(spec.components.schemas[m[1]], depth + 1);
  }
  if (Array.isArray(schema.allOf)) {
    return schema.allOf.reduce((acc, part) => {
      const resolved = derefSchema(part, depth + 1);
      return {
        ...acc,
        ...resolved,
        properties: { ...(acc.properties || {}), ...(resolved.properties || {}) },
        required: [...new Set([...(acc.required || []), ...(resolved.required || [])])],
      };
    }, { ...schema, allOf: undefined });
  }
  return schema;
};
let requestRejectPass = 0, requestRejectFail = 0;
let unknownFieldChecks = 0, requiredFieldChecks = 0;
if (cookie) {
  for (const { method, path, op, params } of operations) {
    if (!op.requestBody) continue;
    const contract = requestSchemaFor(op);
    if (!contract) {
      requestRejectFail++;
      check(false, `request validation ${method.toUpperCase()} ${path}`, "request body has no JSON schema");
      continue;
    }
    let target = path;
    for (const prm of params.filter(p => p.in === "path")) {
      target = target.replace(`{${prm.name}}`, resolveParam(prm.name, path) || PLACEHOLDER);
    }
    const negative = async (body, kind) => {
      const r = await req(method, target, { cookie, body });
      if (r.status === 400) requestRejectPass++;
      else {
        requestRejectFail++;
        check(false, `request validation ${method.toUpperCase()} ${path} (${kind})`, `expected 400, got ${r.status}: ${(r.text || "").slice(0, 160)}`);
      }
    };
    unknownFieldChecks++;
    await negative({ __unexpected_contract_field__: "invalid" }, "unknown field");
    const resolved = derefSchema(contract.schema);
    if (Array.isArray(resolved.required) && resolved.required.length > 0) {
      requiredFieldChecks++;
      await negative({}, "missing required");
    }
  }
} else {
  requestRejectFail++;
  check(false, "request validation sweep", "no admin session");
}

// ---------- 5. delete temporary fixtures (and validate cleanup responses) ----------
let cleanupPass = 0, cleanupFail = 0;
for (const [method, path] of cleanup.reverse()) {
  const template = method === "DELETE" ? path.replace(/[0-9a-f-]{36}$/i, "{id}") : path;
  const op = spec.paths["/api/v1" + template]?.[method.toLowerCase()];
  const r = await req(method, path, { cookie });
  if (r.status < 200 || r.status >= 300) {
    cleanupFail++;
    check(false, `cleanup ${method} ${template}`, `status ${r.status}`);
    continue;
  }
  cleanupPass++;
  if (op && r.json !== undefined) validateAgainstDeclared(op, r.json, `${method} ${template}`);
}

// Restore the admin profile renamed by the self-profile step above: a persistent
// change to seeded state, not a deletable fixture. Without this the sweep leaves
// the shared CI database dirty for every later step (the Playwright matrix).
const restoreProfile = await req("PATCH", "/auth/me/profile", { cookie, body: { firstName: adminFirstName } });
if (restoreProfile.status < 200 || restoreProfile.status >= 300) {
  cleanupFail++;
  check(false, "cleanup PATCH /auth/me/profile (restore admin name)", `status ${restoreProfile.status}`);
} else {
  cleanupPass++;
}

// ---------- summary ----------
const authChecks = results.filter(r => r.name.startsWith("auth "));
const authFailed = authChecks.filter(r => !r.ok);
for (const r of results.filter(r => !r.ok)) console.log(`FAIL ${r.name} ${r.detail}`);
if (skips.length) for (const s of skips) console.log(`SKIP ${s}`);
console.log(`\nWrite-path sweep: ${coveredWriteOps.size} mutating operation(s) executed`);
console.log(`Auth enforcement: ${authChecks.length - authFailed.length}/${authChecks.length} documented protected operations answered 401 unauthenticated`);
console.log(`GET contract: ${getPass} passed, ${getFail} failed, ${getSkip} skipped`);
console.log(`Fixture cleanup: ${cleanupPass} passed, ${cleanupFail} failed`);
console.log(`Response schemas declared in OpenAPI: ${schemaCount}/${operations.length} operations (${jsonSchemaCount} JSON, ${schemaCount - jsonSchemaCount} text/event-stream/plain/binary)`);
console.log(`Request schema runtime validation: ${requestSchemaPass} passed, ${requestSchemaFail} failed (login + write fixtures)`);
console.log(`Request rejection sweep: ${requestRejectPass} passed, ${requestRejectFail} failed (${unknownFieldChecks} ops unknown-field, ${requiredFieldChecks} ops missing-required, all expect 400)`);
console.log(`Response schema runtime validation: ${runtimeSchemaPass} passed, ${runtimeSchemaFail} failed (login + fixture write/delete + GET responses)`);
console.log(failures ? `API CONTRACT FAIL (${failures} failure${failures === 1 ? "" : "s"})` : "API CONTRACT PASS");
process.exitCode = failures ? 1 : 0;
