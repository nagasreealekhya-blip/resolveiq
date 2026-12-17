// Portfolio screenshots via Playwright against running web app.
import { createRequire } from "module";
import fs from "fs";
// @playwright/test lives in apps/web (pnpm strict resolution from repo root fails)
const req = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { chromium } = req("@playwright/test");
fs.mkdirSync("docs/screenshots", { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shots = [];
async function shot(name, fn) { try { await fn(); await page.waitForTimeout(1500); await page.screenshot({ path: `docs/screenshots/${name}.png` }); shots.push(name); console.log("shot", name); } catch (e) { console.log("FAILED", name, String(e).slice(0, 200)); } }
await shot("login", async () => { await page.goto("http://localhost:3000/login"); });
await shot("dashboard", async () => {
  await page.getByLabel(/email/i).fill("admin@resolveiq.local");
  await page.getByLabel(/password/i).fill("Admin@12345");
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL("**/dashboard"); await page.waitForTimeout(2500);
});
await shot("incidents", async () => { await page.goto("http://localhost:3000/incidents"); await page.waitForTimeout(1500); });
await shot("incident-detail", async () => { const id = await page.evaluate(async () => { const r = await fetch("http://localhost:4000/api/v1/incidents?limit=1", { credentials: "include" }); const j = await r.json(); return (j.data || [])[0]?.id; }); if (!id) throw new Error("no incident id"); await page.goto(`http://localhost:3000/incidents/${id}`); await page.waitForTimeout(2000); await page.evaluate(() => window.scrollTo(0, 0)); });
await shot("assets", async () => { await page.goto("http://localhost:3000/assets"); await page.waitForTimeout(1500); });
await shot("risks", async () => { await page.goto("http://localhost:3000/risks"); await page.waitForTimeout(1500); });
await shot("infrastructure", async () => { await page.goto("http://localhost:3000/infrastructure"); await page.waitForTimeout(2000); });
await shot("ai-risk", async () => { await page.goto("http://localhost:3000/ai-risk"); await page.waitForTimeout(2000); });
await shot("analytics", async () => { await page.goto("http://localhost:3000/analytics"); await page.waitForTimeout(2500); });
await shot("admin-users", async () => { await page.goto("http://localhost:3000/admin/users"); await page.waitForTimeout(1200); await page.getByPlaceholder("Search…").first().fill("resolveiq.local"); await page.waitForTimeout(1500); });
await shot("knowledge-base", async () => { await page.goto("http://localhost:3000/knowledge-base"); await page.waitForTimeout(1500); });
await browser.close();
console.log("done:", shots.join(", "));
