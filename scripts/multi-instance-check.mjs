// Multi-instance verification (10/10 scalability workstream).
// Starts Redis + two API containers from the production image against the dev Postgres and checks:
//   1. both instances are healthy,
//   2. the auth rate-limit window is SHARED through Redis (the 6th request is 429 on either instance),
//   3. Redis outage does not take the API down (memory fallback), and recovery resumes,
//   4. a session created on instance A works on instance B (stateless API, shared DB),
//   5. without Redis, each instance has its OWN window (the A/B contrast for #2).
// Prerequisites: Docker engine running, `resolveiq-api:dev` image built, dev DB migrated+seeded.
// Usage: node scripts/multi-instance-check.mjs
import { execFileSync } from "child_process";

const IMAGE = process.env.API_IMAGE || "resolveiq-api:dev";
const DB = process.env.MULTI_DATABASE_URL || "postgresql://postgres:resolveiq@host.docker.internal:5432/resolveiq_fresh?schema=public";
const SECRET = "multi-instance-check-secret-at-least-32";
const NET = "riq-multi-net", REDIS = "riq-multi-redis", A = "riq-multi-api-a", B = "riq-multi-api-b";
const PA = 4400, PB = 4401, MAX = 5;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); if (!ok) failures++; };
const docker = args => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const rm = name => { try { docker(["rm", "-f", name]); } catch {} };
const get = async (port, path) => { try { const r = await fetch(`http://localhost:${port}/api/v1${path}`); return r.status; } catch { return 0; } };
const waitHealthy = async port => { for (let i = 0; i < 60; i++) { if ((await get(port, "/health")) === 200) return true; await sleep(1000); } return false; };

function startApi(name, port, extra = []) {
  docker(["run", "-d", "--name", name, "--network", NET, "-p", `${port}:4000`,
    "-e", `DATABASE_URL=${DB}`, "-e", `JWT_SECRET=${SECRET}`, "-e", "NODE_ENV=production",
    "-e", "RATE_LIMIT_MAX=5", "-e", "RATE_LIMIT_TTL_MS=5000", "-e", "WEB_ORIGIN=http://localhost:3000",
    ...extra, IMAGE]);
}

try {
  for (const n of [A, B, REDIS]) rm(n);
  try { docker(["network", "rm", NET]); } catch {}
  docker(["network", "create", NET]);
  console.log(docker(["run", "-d", "--name", REDIS, "--network", NET, "redis:7-alpine"]));
  startApi(A, PA, ["-e", `REDIS_URL=redis://${REDIS}:6379`]);
  startApi(B, PB, ["-e", `REDIS_URL=redis://${REDIS}:6379`]);
  const upA = await waitHealthy(PA), upB = await waitHealthy(PB);
  check("both API instances healthy", upA && upB, `${upA}/${upB}`);

  // Shared rate-limit window: alternate instances, limit is 5 per window.
  const statuses = [];
  for (let i = 0; i < MAX + 1; i++) statuses.push(await get(i % 2 ? PB : PA, "/auth/me"));
  check("rate-limit window is shared via Redis", statuses.slice(0, MAX).every(s => s === 401) && statuses[MAX] === 429, statuses.join(","));

  // Redis outage: requests still answered (memory fallback), then recovery.
  docker(["stop", REDIS]);
  const during = [await get(PA, "/auth/me"), await get(PB, "/auth/me")];
  check("API stays up during a Redis outage (memory fallback)", during.every(s => s === 401), during.join(","));
  docker(["start", REDIS]);
  await sleep(6000); // let the shared window (5s TTL) expire
  const after = [await get(PA, "/auth/me"), await get(PB, "/auth/me")];
  check("API recovers after Redis returns", after.every(s => s === 401), after.join(","));

  // Cross-instance session: login on A, use the cookie on B.
  await sleep(6000); // fresh rate-limit window
  const login = await fetch(`http://localhost:${PA}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@resolveiq.local", password: "Admin@12345" }) });
  const cookie = (login.headers.getSetCookie?.() || []).map(c => c.split(";")[0]).join("; ");
  const title = "multi-instance check " + Date.now();
  const created = await fetch(`http://localhost:${PA}/api/v1/incidents`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ title, description: "created on A, read on B", priority: "LOW" }) });
  const body = await created.json().catch(() => ({}));
  const readOnB = await fetch(`http://localhost:${PB}/api/v1/incidents/${body?.id}`, { headers: { Cookie: cookie } });
  check("session and data work across instances", login.status === 201 && created.status === 201 && readOnB.status === 200, `login ${login.status}, create ${created.status}, read-on-B ${readOnB.status}`);

  // A/B contrast: fresh instances without Redis each keep their own window.
  for (const n of [A, B]) rm(n);
  startApi(A, PA); startApi(B, PB);
  const upA2 = await waitHealthy(PA), upB2 = await waitHealthy(PB);
  const own = [];
  for (let i = 0; i < MAX * 2; i++) own.push(await get(i % 2 ? PB : PA, "/auth/me"));
  check("without Redis each instance has its own window", upA2 && upB2 && own.every(s => s === 401), own.join(","));
} finally {
  for (const n of [A, B, REDIS]) rm(n);
  try { docker(["network", "rm", NET]); } catch {}
  console.log(failures ? `${failures} check(s) FAILED` : "MULTI-INSTANCE CHECKS PASS");
  process.exit(failures ? 1 : 0);
}
