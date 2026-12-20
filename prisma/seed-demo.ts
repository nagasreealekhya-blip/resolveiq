/**
 * Demo dataset layered on top of prisma/seed.ts.
 *
 *   corepack pnpm --filter @apps/api exec tsx prisma/seed-demo.ts
 *
 * Deterministic (seeded PRNG) and idempotent: if the DEMO- asset marker already
 * exists it does nothing. Timestamps are relative to DEMO_BASE_DATE (default: today
 * at 00:00 UTC) so two resets on the same day reproduce the same state.
 * Never use against production data - scripts/demo-reset.mjs enforces the guard.
 */
import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { scoreRisk } from "../apps/api/src/domain/risk-scoring";

const db = new PrismaClient();
const SEED = 20261220;
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(SEED);
const pick = <T,>(a: T[]): T => a[Math.floor(rand() * a.length)];
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const BASE = process.env.DEMO_BASE_DATE ? new Date(process.env.DEMO_BASE_DATE) : new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
const daysAgo = (d: number, h = 0) => new Date(BASE.getTime() - d * 86400000 + h * 3600000);

async function ensureUser(email: string, pw: string, first: string, last: string, role: string) {
  const u = await db.user.upsert({ where: { email }, update: {}, create: { email, passwordHash: await bcrypt.hash(pw, 10), firstName: first, lastName: last } });
  const r = await db.role.findUniqueOrThrow({ where: { name: role } });
  await db.userRole.upsert({ where: { userId_roleId: { userId: u.id, roleId: r.id } }, update: {}, create: { userId: u.id, roleId: r.id } });
  return u;
}

async function main() {
  if (await db.asset.count({ where: { serialNumber: { startsWith: "DEMO-" } } })) {
    console.log("Demo data already present - nothing to do (run scripts/demo-reset.mjs for a fresh state).");
    return;
  }
  const demoPw = process.env.SEED_DEMO_PASSWORD || "Demo@12345";
  const admin = await db.user.findUniqueOrThrow({ where: { email: process.env.SEED_ADMIN_EMAIL || "admin@resolveiq.local" } });
  const manager = await db.user.findUniqueOrThrow({ where: { email: "manager@resolveiq.local" } });
  const agent = await db.user.findUniqueOrThrow({ where: { email: "agent@resolveiq.local" } });
  const agent2 = await db.user.findUniqueOrThrow({ where: { email: "agent2@resolveiq.local" } });
  const employee = await db.user.findUniqueOrThrow({ where: { email: "employee@resolveiq.local" } });
  const extras = [
    await ensureUser("nina.ops@resolveiq.local", demoPw, "Nina", "Operations", "AGENT"),
    await ensureUser("sam.employee@resolveiq.local", demoPw, "Sam", "Employee", "EMPLOYEE"),
    await ensureUser("raj.employee@resolveiq.local", demoPw, "Raj", "Employee", "EMPLOYEE"),
    await ensureUser("linda.manager@resolveiq.local", demoPw, "Linda", "Manager", "MANAGER"),
  ];
  const team = await db.team.findFirstOrThrow({ where: { name: "Service Desk" } });
  const agents = [agent, agent2, extras[0], manager];
  const reporters = [employee, extras[1], extras[2], agent, manager];
  const categories = await db.incidentCategory.findMany();
  const policies = await db.sLAPolicy.findMany();
  const policyFor = (p: string) => policies.find(x => x.priority === p) ?? policies.find(x => x.priority === null) ?? policies[0];

  // ---------------- incidents (120 over 120 days) ----------------
  const templates: Record<string, string[]> = {
    Network: ["VPN drops every few minutes", "Wi-Fi keeps disconnecting in meeting room", "Unable to reach internal file share"],
    Software: ["Outlook crashes on startup", "ERP client freezes after login", "Excel add-in fails to load"],
    Hardware: ["Laptop overheating and shutting down", "Docking station not detecting monitor", "Printer jams on every job"],
    Access: ["Locked out of ERP account", "Password reset link expired", "SSO loops back to login page"],
    Email: ["Mailbox full - cannot receive email", "Outlook not syncing shared calendar", "Phishing email reported by user"],
    Security: ["Suspicious login alert on my account", "Malware warning after opening attachment", "USB device blocked by policy"],
  };
  const statusPool = [
    ...Array(52).fill("CLOSED"), ...Array(24).fill("RESOLVED"), ...Array(14).fill("IN_PROGRESS"),
    ...Array(10).fill("ASSIGNED"), ...Array(10).fill("OPEN"), ...Array(6).fill("PENDING"), ...Array(4).fill("REOPENED"),
  ];
  const prioPool = [...Array(8).fill("CRITICAL"), ...Array(26).fill("HIGH"), ...Array(44).fill("MEDIUM"), ...Array(22).fill("LOW")];
  let created = 0;
  for (let i = 0; i < 120; i++) {
    const cat = pick(categories);
    const priority = pick(prioPool);
    const status = pick(statusPool);
    const ageDays = status === "CLOSED" || status === "RESOLVED" ? int(3, 120) : int(0, 30);
    const createdAt = daysAgo(ageDays, int(-8, 8));
    const policy = policyFor(priority);
    const respondedAt = status === "OPEN" ? null : new Date(createdAt.getTime() + int(5, policy?.responseMinutes ?? 60) * 60000);
    const resolvedAt = status === "RESOLVED" || status === "CLOSED" ? new Date(createdAt.getTime() + int(30, Math.max(60, policy?.resolutionMinutes ?? 1440)) * 60000) : null;
    const closedAt = status === "CLOSED" && resolvedAt ? new Date(resolvedAt.getTime() + int(1, 48) * 3600000) : null;
    const assigneeId = status === "OPEN" ? null : pick(agents).id;
    const inc = await db.incident.create({
      data: {
        title: `${pick(templates[cat.name] ?? ["IT support request"])} (#${i + 1})`,
        description: "Reported through the demo dataset. The user describes the problem and the steps already tried.",
        categoryId: cat.id, priority: priority as any, urgency: priority as any, impact: priority as any,
        status: status as any, reporterId: pick(reporters).id, assigneeId, teamId: team.id,
        slaPolicyId: policy?.id, source: "DEMO", createdAt,
        responseDueAt: policy ? new Date(createdAt.getTime() + policy.responseMinutes * 60000) : null,
        resolutionDueAt: policy ? new Date(createdAt.getTime() + policy.resolutionMinutes * 60000) : null,
        respondedAt, resolvedAt, closedAt, reopenedCount: status === "REOPENED" ? 1 : 0,
      },
    });
    created++;
    await db.incidentHistory.create({ data: { incidentId: inc.id, actorId: inc.reporterId, action: "INCIDENT_CREATED", createdAt } });
    if (assigneeId) await db.incidentHistory.create({ data: { incidentId: inc.id, actorId: manager.id, action: "INCIDENT_ASSIGNED", field: "assigneeId", newValue: assigneeId, createdAt: new Date(createdAt.getTime() + 3600000) } });
    if (resolvedAt) await db.incidentHistory.create({ data: { incidentId: inc.id, actorId: assigneeId, action: "INCIDENT_STATUS_CHANGED", field: "status", oldValue: "IN_PROGRESS", newValue: status, createdAt: resolvedAt } });
    if (rand() < 0.35) {
      await db.incidentComment.create({ data: { incidentId: inc.id, authorId: pick(agents).id, body: "Working on it - reproduced the issue and checking logs.", isInternal: rand() < 0.4, createdAt: new Date(createdAt.getTime() + 5400000) } });
      await db.incidentComment.create({ data: { incidentId: inc.id, authorId: inc.reporterId, body: "Thanks, still happening on my side.", createdAt: new Date(createdAt.getTime() + 9000000) } });
    }
    if (assigneeId && status !== "CLOSED" && rand() < 0.4) {
      await db.notification.create({ data: { userId: assigneeId, type: "INCIDENT", title: `Assigned: ${inc.title}`, body: "A demo incident needs attention.", link: `/incidents/${inc.id}`, createdAt: new Date(createdAt.getTime() + 600000) } });
    }
  }

  // ---------------- assets ----------------
  const assetTypes = ["LAPTOP", "DESKTOP", "MONITOR", "PRINTER", "SERVER", "NETWORK", "PHONE"];
  const locations = ["HQ - Floor 1", "HQ - Floor 2", "Data center", "Remote"];
  for (let i = 0; i < 14; i++) {
    await db.asset.create({
      data: {
        name: `${pick(assetTypes)} asset ${i + 1}`, type: pick(assetTypes), status: pick(["IN_USE", "IN_USE", "IN_STOCK", "MAINTENANCE", "RETIRED"]),
        serialNumber: `DEMO-${String(i + 1).padStart(4, "0")}`, location: pick(locations), assignedUserId: pick([...reporters, ...agents]).id,
        teamId: team.id, purchaseDate: daysAgo(int(400, 1500)), warrantyUntil: daysAgo(int(-700, 60)), notes: "Seeded demo asset.",
      },
    });
  }

  // ---------------- risks ----------------
  const riskTitles = ["Unpatched internet-facing server", "Single VPN gateway", "Backup restore untested for file server", "Shared admin credentials in spreadsheet", "Phishing susceptibility in finance", "Aging laptop fleet past warranty", "No offsite copy of payroll data", "Third-party access without review"];
  for (const [i, title] of riskTitles.entries()) {
    const likelihood = int(1, 5), impact = int(1, 5);
    const s = scoreRisk(likelihood, impact);
    const r = scoreRisk(Math.max(1, likelihood - 1), Math.max(1, impact - 1));
    await db.risk.create({
      data: {
        title, description: "Seeded demo risk for the risk register and dashboard.", category: pick(["OPERATIONAL", "SECURITY", "COMPLIANCE", "FINANCIAL", "TECHNICAL"]),
        likelihood: s.likelihood, impactScore: s.impactScore, inherentScore: s.score, riskLevel: s.riskLevel,
        residualLikelihood: r.likelihood, residualImpactScore: r.impactScore, residualScore: r.score, residualRiskLevel: r.riskLevel,
        mitigationPlan: "Owner to implement the documented mitigation.", ownerId: pick([admin, manager, extras[3]]).id, status: pick(["OPEN", "MITIGATING", "ACCEPTED"]), reviewDate: daysAgo(-int(10, 90)),
      },
    });
  }

  // ---------------- service requests ----------------
  const srTitles = ["New starter laptop and accounts", "Install approved design software", "VPN access for remote work", "Email alias for support inbox", "Password reset for warehouse user", "Additional monitor"];
  for (const [i, title] of srTitles.entries()) {
    await db.serviceRequest.create({
      data: {
        title, description: "Seeded demo request.", category: pick(["Hardware", "Software", "Access", "Email"]),
        status: pick(["OPEN", "PENDING_APPROVAL", "APPROVED", "IN_PROGRESS", "FULFILLED", "CLOSED"]) as any,
        requesterId: pick(reporters).id, approverId: manager.id, createdAt: daysAgo(int(1, 30)),
      },
    });
  }

  // ---------------- knowledge base ----------------
  const kbCats = await db.knowledgeCategory.findMany();
  const kbMore = [
    ["Printer troubleshooting checklist", "Check paper, toner, queue state; restart spooler; reinstall driver; escalate with the job log.", "Software"],
    ["Phishing: what to do", "Do not click links. Report the message. Change your password if credentials were entered. Contact security.", "Accounts"],
    ["Wi-Fi slow in a meeting room", "Prefer wired connection. Check AP channel congestion. Report the room number to the network team.", "Networking"],
    ["Reinstall the VPN client", "Uninstall, reboot, download the current client, connect with MFA, verify the tunnel address.", "Networking"],
    ["New laptop first-day setup", "Sign in, enroll MFA, install from the company portal, connect VPN, verify email and printers.", "Accounts"],
  ] as const;
  for (const [title, body, cat] of kbMore) {
    if (await db.knowledgeArticle.findFirst({ where: { title } })) continue;
    await db.knowledgeArticle.create({ data: { title, body, categoryId: pick(kbCats).id, authorId: agent.id, status: "PUBLISHED", tags: ["demo", "how-to"], publishedAt: daysAgo(int(1, 60)) } });
  }

  console.log(`Demo data complete: ${created} incidents, 14 assets, ${riskTitles.length} risks, ${srTitles.length} requests, ${kbMore.length} KB articles.`);
}
main().finally(() => db.$disconnect());
