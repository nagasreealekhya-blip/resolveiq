// Role × endpoint authorization matrix against a running API. Exits non-zero on failure.
// Complements security-checks.mjs: that script probes specific attacks, this one checks
// that every role sees exactly the access level the permission model intends.
//
// Usage: node scripts/permission-matrix.mjs   (API must be running and seeded)
const B = process.env.API || "http://localhost:4000/api/v1";
const ROLES = {
  admin: { email: "admin@resolveiq.local", password: "Admin@12345" },
  manager: { email: "manager@resolveiq.local", password: "Manager@123" },
  agent: { email: "agent@resolveiq.local", password: "Agent@12345" },
  employee: { email: "employee@resolveiq.local", password: "Employee@123" },
};
const ALLOW = "allow"; // must be authenticated and not forbidden (business 4xx is fine)
const DENY = "deny"; // must be 401/403
const STATUS = (n) => n; // exact HTTP status
const PROBE_ID = "00000000-0000-0000-0000-000000000000";

// GET probes only, so the matrix has no side effects.
const ENDPOINTS = [
  { path: "/auth/me", admin: STATUS(200), manager: STATUS(200), agent: STATUS(200), employee: STATUS(200) },
  { path: "/incidents", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/knowledge-base", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/service-catalog", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/notifications", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/users", admin: STATUS(200), manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/roles", admin: STATUS(200), manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/permissions", admin: STATUS(200), manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/audit-logs", admin: STATUS(200), manager: DENY, agent: DENY, employee: DENY },
  // Overview is intentionally any-of analytics:read / incidents:read / incidents:create:
  // every role that can see or report incidents gets the dashboard; /analytics/performance is analytics-only.
  { path: "/analytics/overview", admin: STATUS(200), manager: STATUS(200), agent: STATUS(200), employee: STATUS(200) },
  { path: "/ai/trends", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/assets", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: "/risks", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: "/infrastructure/status", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/changes", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: "/problems", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: "/service-requests", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/teams", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/categories", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/priorities", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  // Added with the v1.0 surfaces (timeline, workflows, AI evaluation) and the remaining read routes.
  { path: "/auth/sessions", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/dashboard", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/knowledge-base/categories", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/ai/predictions", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  // ai:use OR analytics:read - every seeded role has ai:use.
  { path: "/ai/evaluation", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  // SLA read endpoints are any-of sla:read / incidents:read, so every role that can read incidents may view them.
  { path: "/sla/policies", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/sla/holidays", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/analytics/performance", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/service-scorecards", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/workflows", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/workflows/runs", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  // Item-level read routes with a non-existent id: authorization still decides
  // before lookup, so authorized roles get a business 4xx and denied roles get 403.
  { path: `/users/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: `/teams/${PROBE_ID}/workload`, admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: `/workflows/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: `/incidents/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: `/incidents/${PROBE_ID}/history`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: `/incidents/${PROBE_ID}/timeline`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: `/incidents/${PROBE_ID}/attachments/${PROBE_ID}/download`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: `/problems/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: `/changes/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: `/assets/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: `/risks/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: DENY },
  { path: `/service-requests/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: `/knowledge-base/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: `/service-catalog/${PROBE_ID}`, admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/knowledge-base/search/fulltext?q=login", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  // SLA breaches/compliance are analytics/sla-read only, unlike policy/holiday reads.
  { path: "/sla/breaches", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/sla/compliance", admin: ALLOW, manager: ALLOW, agent: DENY, employee: DENY },
  { path: "/ai/risk", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/ai/health", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/auth/mfa/status", admin: STATUS(200), manager: STATUS(200), agent: STATUS(200), employee: STATUS(200) },
  { path: "/notifications/unread-count", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
  { path: "/notifications/preferences", admin: ALLOW, manager: ALLOW, agent: ALLOW, employee: ALLOW },
];

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
};

async function raw(method, path, { cookie, body } = {}) {
  const r = await fetch(B + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  await r.text().catch(() => "");
  return { status: r.status, headers: r.headers };
}
const cookieOf = (res) =>
  (res.headers.get("set-cookie") || "")
    .match(/[^,;]+=[^;,]+/g)
    ?.filter((p) => p.includes("_token"))
    .join("; ") || "";

async function login(role) {
  const r = await raw("POST", "/auth/login", { body: ROLES[role] });
  const c = cookieOf(r);
  check(`${role} login`, (r.status === 200 || r.status === 201) && !!c, String(r.status));
  return c;
}

const cookies = {};
for (const role of Object.keys(ROLES)) cookies[role] = await login(role);

// Unauthenticated baseline: protected endpoints must reject.
for (const path of ["/users", "/incidents", "/audit-logs", "/workflows", "/ai/evaluation"]) {
  const r = await raw("GET", path);
  check(`unauth ${path} -> 401`, r.status === 401, String(r.status));
}

// Safe mutation authorization probes: every request carries an unknown body
// field so DTO whitelisting rejects it with 400 after the permission guard has
// run (denied roles get 403 before validation). ALLOWED_MUTATION = exact 400,
// proving the caller passed authorization without touching business state.
const ALLOWED_MUTATION = STATUS(400);
const MUTATIONS = [
  { method: "POST", path: "/incidents", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: ALLOWED_MUTATION },
  { method: "PATCH", path: `/incidents/${PROBE_ID}`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: DENY },
  { method: "POST", path: `/incidents/${PROBE_ID}/comments`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: ALLOWED_MUTATION },
  { method: "POST", path: "/categories", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "PATCH", path: `/categories/${PROBE_ID}`, admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/priorities", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/users", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "PATCH", path: `/users/${PROBE_ID}`, admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "PATCH", path: `/roles/${PROBE_ID}/permissions`, admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/permissions", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/teams", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: `/teams/${PROBE_ID}/members`, admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/workflows", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/sla/policies", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "PATCH", path: `/sla/holidays/${PROBE_ID}`, admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: DENY },
  { method: "POST", path: "/service-requests", admin: ALLOWED_MUTATION, manager: DENY, agent: DENY, employee: ALLOWED_MUTATION },
  { method: "POST", path: `/service-requests/${PROBE_ID}/approve`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "POST", path: "/problems", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "PATCH", path: `/changes/${PROBE_ID}`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "POST", path: `/changes/${PROBE_ID}/approve`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "POST", path: "/knowledge-base", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: DENY },
  { method: "POST", path: "/knowledge-base/categories", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: DENY },
  { method: "PATCH", path: `/knowledge-base/${PROBE_ID}`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: DENY },
  { method: "POST", path: "/service-catalog", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "POST", path: "/assets", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "POST", path: "/risks", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "POST", path: "/service-scorecards/snapshot", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: DENY, employee: DENY },
  { method: "PATCH", path: `/ai/predictions/${PROBE_ID}/feedback`, admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: ALLOWED_MUTATION },
  { method: "PATCH", path: "/notifications/preferences", admin: ALLOWED_MUTATION, manager: ALLOWED_MUTATION, agent: ALLOWED_MUTATION, employee: ALLOWED_MUTATION },
];

const header = ["endpoint".padEnd(22), ...Object.keys(ROLES).map((r) => r.padStart(9))].join(" ");
console.log("\n" + header);
for (const e of ENDPOINTS) {
  const cells = [];
  for (const role of Object.keys(ROLES)) {
    const r = await raw("GET", e.path, { cookie: cookies[role] });
    const s = r.status;
    const want = e[role];
    cells.push(String(s).padStart(9));
    // Invariants that hold regardless of the declared expectation:
    check(`${role} ${e.path} no server error`, s < 500, String(s));
    if (role === "admin") check(`admin ${e.path} not forbidden`, s !== 401 && s !== 403, String(s));
    if (want === DENY) check(`${role} ${e.path} denied`, s === 401 || s === 403, String(s));
    else if (want === ALLOW) check(`${role} ${e.path} allowed`, s !== 401 && s !== 403, String(s));
    else if (typeof want === "number") check(`${role} ${e.path} -> ${want}`, s === want, String(s));
  }
  console.log([e.path.padEnd(22), ...cells].join(" "));
}

// --- Mutation authorization matrix (safe invalid-body probes; no side effects) ---
console.log("\nMutation probes (invalid body -> expected 400 when authorized, 403 when denied):");
console.log(header);
for (const e of MUTATIONS) {
  const cells = [];
  for (const role of Object.keys(ROLES)) {
    const r = await raw(e.method, e.path, { cookie: cookies[role], body: { __probe__: "invalid" } });
    const s = r.status;
    const want = e[role];
    cells.push(String(s).padStart(9));
    check(`${role} ${e.method} ${e.path} no server error`, s < 500, String(s));
    if (want === ALLOWED_MUTATION) check(`${role} ${e.method} ${e.path} authorized (400)`, s === 400, String(s));
    else if (want === DENY) check(`${role} ${e.method} ${e.path} denied`, s === 401 || s === 403, String(s));
  }
  console.log([`${e.method} ${e.path}`.padEnd(22), ...cells].join(" "));
}

// Unauthenticated mutations must always 401.
for (const m of [
  ["POST", "/incidents"],
  ["PATCH", `/users/${PROBE_ID}`],
  ["POST", "/workflows"],
  ["POST", "/service-requests"],
]) {
  const r = await raw(m[0], m[1], { body: { __probe__: "invalid" } });
  check(`unauth ${m[0]} ${m[1]} -> 401`, r.status === 401, String(r.status));
}

// --- Dynamic IDOR probe: the timeline route must apply the same visibility rule as the detail route ---
const getJson = async (path, cookie) => (await fetch(B + path, { headers: cookie ? { Cookie: cookie } : {} })).json().catch(() => null);
const empMe = await getJson("/auth/me", cookies.employee);
const empId = empMe?.id || empMe?.sub;
const allInc = empId ? await getJson("/incidents?limit=50", cookies.admin) : null;
const foreign = (allInc?.data || []).find((i) => i.reporterId && i.reporterId !== empId);
if (foreign) {
  const asAdmin = await raw("GET", `/incidents/${foreign.id}/timeline`, { cookie: cookies.admin });
  const asEmp = await raw("GET", `/incidents/${foreign.id}/timeline`, { cookie: cookies.employee });
  check("admin timeline of any incident -> 200", asAdmin.status === 200, String(asAdmin.status));
  check("employee timeline of a foreign incident -> 403", asEmp.status === 403, String(asEmp.status));
} else {
  console.log("SKIP timeline IDOR probe (no incident outside the employee's scope, or no employee id)");
}

console.log(failures ? `\n${failures} FAILURE(S)` : "\nPERMISSION MATRIX PASS");
process.exit(failures ? 1 : 0);
