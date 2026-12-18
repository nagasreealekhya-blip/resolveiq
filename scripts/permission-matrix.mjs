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
for (const path of ["/users", "/incidents", "/audit-logs"]) {
  const r = await raw("GET", path);
  check(`unauth ${path} -> 401`, r.status === 401, String(r.status));
}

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

console.log(failures ? `\n${failures} FAILURE(S)` : "\nPERMISSION MATRIX PASS");
process.exit(failures ? 1 : 0);
