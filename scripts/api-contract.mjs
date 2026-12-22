// Runtime API contract against a running, seeded API. Complements the static checks:
//   - every documented operation exists and enforces authentication (401 unauthenticated),
//   - every documented GET answers 2xx for an admin with a JSON payload,
//   - list responses follow the {data, meta} envelope policy (never a bare array),
//   - every successful login, fixture write and GET response is validated at runtime
//     against the response schema declared for its operation in docs/openapi.json,
//   - request payloads used for login + write fixtures are checked against the
//     declared request schema; temporary fixtures cover every path id the GET pass
//     needs and are deleted afterwards (zero skips are allowed),
//   - every documented JSON request body rejects an unknown field with 400 and every
//     request body with required fields rejects an empty object with 400 (no side effects).
// It also reports how many operations declare response/request schemas in OpenAPI
// (all 148 operations declare a success response schema).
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
let requestSchemaPass = 0, requestSchemaFail = 0;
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

async function req(method, path, { cookie, body, stream, form } = {}) {
  const headers = { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) };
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

// ---------- 3. request-validation sweep over every documented JSON request body ----------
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

// ---------- 4. delete temporary fixtures (and validate cleanup responses) ----------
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

// ---------- summary ----------
const authChecks = results.filter(r => r.name.startsWith("auth "));
const authFailed = authChecks.filter(r => !r.ok);
for (const r of results.filter(r => !r.ok)) console.log(`FAIL ${r.name} ${r.detail}`);
if (skips.length) for (const s of skips) console.log(`SKIP ${s}`);
console.log(`\nAuth enforcement: ${authChecks.length - authFailed.length}/${authChecks.length} documented protected operations answered 401 unauthenticated`);
console.log(`GET contract: ${getPass} passed, ${getFail} failed, ${getSkip} skipped`);
console.log(`Fixture cleanup: ${cleanupPass} passed, ${cleanupFail} failed`);
console.log(`Response schemas declared in OpenAPI: ${schemaCount}/${operations.length} operations (${jsonSchemaCount} JSON, ${schemaCount - jsonSchemaCount} text/event-stream/plain/binary)`);
console.log(`Request schema runtime validation: ${requestSchemaPass} passed, ${requestSchemaFail} failed (login + write fixtures)`);
console.log(`Request rejection sweep: ${requestRejectPass} passed, ${requestRejectFail} failed (${unknownFieldChecks} ops unknown-field, ${requiredFieldChecks} ops missing-required, all expect 400)`);
console.log(`Response schema runtime validation: ${runtimeSchemaPass} passed, ${runtimeSchemaFail} failed (login + fixture write/delete + GET responses)`);
console.log(failures ? `API CONTRACT FAIL (${failures} failure${failures === 1 ? "" : "s"})` : "API CONTRACT PASS");
process.exitCode = failures ? 1 : 0;
