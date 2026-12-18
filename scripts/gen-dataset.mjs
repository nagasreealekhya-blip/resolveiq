// Deterministic performance dataset generator (10/10 Phase 3).
// Builds `count` incidents (+ reference users/teams/categories/policies) into a
// SCRATCH database so query plans can be measured at production-like volume
// without touching dev data.
//
// Safety: refuses any DB whose name does not match ^resolveiq_perf(@|$|_) —
// the target must look like resolveiq_perf (optionally suffixed, e.g.
// resolveiq_perf_before). The schema must already exist there:
//   createdb resolveiq_perf
//   DATABASE_URL=postgresql://.../resolveiq_perf pnpm --filter @apps/api exec prisma migrate deploy --schema ../../prisma/schema.prisma
// Usage:
//   node scripts/gen-dataset.mjs [--count=100000] [--seed=42] [--wipe]
// DATABASE_URL (env or root .env) selects the scratch DB. --wipe deletes
// generated rows (users with @perf.local emails, perf teams/categories/incidents) first.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PrismaClient } from "@prisma/client";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const p of [path.join(root, ".env")]) {
  try { for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) { const m = line.match(/^([^#=]+)=(.*)$/); if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, ""); } } catch {}
}
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const COUNT = Math.max(0, parseInt(args.count || "100000", 10));
const SEED = parseInt(args.seed || "42", 10);
const url = new URL(process.env.DATABASE_URL);
const dbName = decodeURIComponent(url.pathname.replace("/", ""));
if (!/^resolveiq_perf(@|$|_)/.test(dbName) && dbName !== "resolveiq_perf" && !dbName.startsWith("resolveiq_perf")) {
  console.error(`REFUSING to run against "${dbName}" — target DB name must start with resolveiq_perf`);
  process.exit(2);
}
console.log(`dataset -> ${dbName} (count=${COUNT}, seed=${SEED})`);

// mulberry32 seeded RNG: same seed => same dataset shape on any machine.
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(SEED);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (pairs) => { let x = rand() * 100; for (const [v, w] of pairs) { if ((x -= w) <= 0) return v; } return pairs[pairs.length - 1][0]; };
const DAY = 864e5;

const db = new PrismaClient();
try {
  if (args.wipe) {
    const gone = await db.user.deleteMany({ where: { email: { endsWith: "@perf.local" } } });
    await db.incident.deleteMany({ where: { description: { startsWith: "perf-incident-" } } });
    await db.team.deleteMany({ where: { name: { startsWith: "perf-team-" } } });
    await db.incidentCategory.deleteMany({ where: { name: { startsWith: "perf-cat-" } } });
    console.log(`wipe: removed ${gone.count} perf users (+ cascades)`);
  }

  const t0 = Date.now();
  // --- reference data (created once, reused on re-runs) ---
  const cats = [];
  for (let i = 0; i < 8; i++) {
    const name = `perf-cat-${i}`;
    cats.push(await db.incidentCategory.upsert({ where: { name }, update: {}, create: { name, description: `perf category ${i}` } }));
  }
  const teams = [];
  for (let i = 0; i < 8; i++) {
    const name = `perf-team-${i}`;
    teams.push(await db.team.upsert({ where: { name }, update: {}, create: { name, description: `perf team ${i}` } }));
  }
  const hash = "$2a$10$perfperfperfperfperfperfhB1NbN9d9v9v9v9v9v9v9v9v9v9v9v"; // not a real login hash (offline dataset only)
  const mkUser = async (email, first, last) => db.user.upsert({ where: { email }, update: {}, create: { email, firstName: first, lastName: last, passwordHash: hash } });
  const agents = [], employees = [];
  for (let i = 0; i < 50; i++) agents.push(await mkUser(`agent${i}@perf.local`, `Agent${i}`, "Perf"));
  for (let i = 0; i < 200; i++) employees.push(await mkUser(`emp${i}@perf.local`, `Emp${i}`, "Perf"));
  const manager = await mkUser(`manager@perf.local`, "Mgr", "Perf");
  // Roles (fresh DBs have none until seed): agents -> AGENT, manager -> MANAGER, employees -> EMPLOYEE.
  const roleByName = {};
  for (const rn of ["AGENT", "MANAGER", "EMPLOYEE"]) roleByName[rn] = await db.role.upsert({ where: { name: rn }, update: {}, create: { name: rn } });
  const grant = async (user, rn) => db.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: roleByName[rn].id } }, update: {}, create: { userId: user.id, roleId: roleByName[rn].id } }).catch(() => {});
  for (const a of agents) await grant(a, "AGENT");
  for (const e of employees) await grant(e, "EMPLOYEE");
  await grant(manager, "MANAGER");
  for (const t of teams) await db.team.update({ where: { id: t.id }, data: { managerId: manager.id } }).catch(() => {});
  // team memberships: each agent in 2 teams
  for (const a of agents) for (let k = 0; k < 2; k++) {
    const t = pick(teams);
    await db.teamMember.upsert({ where: { teamId_userId: { teamId: t.id, userId: a.id } }, update: {}, create: { teamId: t.id, userId: a.id } }).catch(() => {});
  }
  const policies = [];
  for (const [prio, resp, res] of [["CRITICAL", 15, 240], ["HIGH", 60, 1440], ["MEDIUM", 240, 4320], ["LOW", 480, 10080]]) {
    const name = `perf-sla-${prio}`;
    policies.push(await db.sLAPolicy.upsert({ where: { name }, update: {}, create: { name, priority: prio, responseMinutes: resp, resolutionMinutes: res, businessHoursOnly: false } }));
  }
  const policyByPrio = Object.fromEntries(policies.map(p => [p.priority, p]));

  // --- incidents in bulk ---
  const existing = await db.incident.count({ where: { description: { startsWith: "perf-incident-" } } });
  const toCreate = Math.max(0, COUNT - existing);
  console.log(`reference data ready in ${Date.now() - t0}ms; existing perf incidents=${existing}, creating=${toCreate}`);
  const now = Date.now();
  const titles = ["VPN drops", "Outlook crash", "Printer jam", "Login locked", "Email quota full", "Laptop overheating", "Phishing report", "DNS latency", "App freeze on launch", "SSO loop"];
  let created = 0;
  for (let base = existing; base < COUNT; base += 1000) {
    const batch = [];
    const n = Math.min(1000, COUNT - base);
    for (let i = 0; i < n; i++) {
      const idx = base + i;
      // Skew recent: age = exponential-ish over 365 days
      const ageDays = Math.floor(Math.pow(rand(), 1.6) * 365);
      const createdAt = new Date(now - ageDays * DAY - Math.floor(rand() * DAY));
      const status = weighted([["OPEN", 12], ["ASSIGNED", 13], ["IN_PROGRESS", 25], ["PENDING", 10], ["RESOLVED", 20], ["CLOSED", 12], ["REOPENED", 4], ["ASSIGNED ", 4]]);
      const cleanStatus = status.trim();
      const priority = weighted([["CRITICAL", 5], ["HIGH", 20], ["MEDIUM", 45], ["LOW", 30]]);
      const resolvedish = ["RESOLVED", "CLOSED"].includes(cleanStatus);
      const respMin = 5 + Math.floor(rand() * 600);
      const resMin = respMin + Math.floor(rand() * 4000);
      const dueDays = priority === "CRITICAL" ? 1 : priority === "HIGH" ? 3 : priority === "MEDIUM" ? 7 : 14;
      const assignee = cleanStatus === "OPEN" && rand() < 0.6 ? null : pick(agents);
      batch.push({
        title: `${pick(titles)} #${idx}`,
        description: `perf-incident-${idx} generated description for query-plan measurement`,
        categoryId: pick(cats).id,
        priority, urgency: priority, impact: priority,
        status: cleanStatus,
        reporterId: pick(employees).id,
        assigneeId: assignee?.id ?? null,
        teamId: pick(teams).id,
        slaPolicyId: policyByPrio[priority]?.id ?? null,
        responseDueAt: new Date(createdAt.getTime() + respMin * 60000),
        resolutionDueAt: new Date(createdAt.getTime() + dueDays * DAY),
        respondedAt: cleanStatus === "OPEN" ? null : new Date(createdAt.getTime() + respMin * 60000),
        resolvedAt: resolvedish ? new Date(createdAt.getTime() + resMin * 60000) : null,
        closedAt: cleanStatus === "CLOSED" ? new Date(createdAt.getTime() + (resMin + 300) * 60000) : null,
        reopenedCount: rand() < 0.08 ? 1 + Math.floor(rand() * 2) : 0,
        createdAt, updatedAt: createdAt,
      });
    }
    await db.incident.createMany({ data: batch });
    created += batch.length;
    if (created % 10000 === 0) console.log(`  ...${created} created (${Date.now() - t0}ms)`);
  }
  const total = await db.incident.count();
  const perf = await db.incident.count({ where: { description: { startsWith: "perf-incident-" } } });
  console.log(`DATASET PASS db=${dbName} incidents=${total} perf=${perf} created=${created} in ${Date.now() - t0}ms`);
} finally {
  await db.$disconnect();
}
