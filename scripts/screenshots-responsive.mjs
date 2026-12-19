// Responsive (375/768/1280) screenshots via Playwright against the running web app.
// Kept separate from screenshots.mjs so the desktop portfolio stills are not overwritten.
import { createRequire } from "module";
import fs from "fs";
// @playwright/test lives in apps/web (pnpm strict resolution from repo root fails)
const req = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { chromium } = req("@playwright/test");

const out = "docs/screenshots/responsive";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

await page.goto("http://localhost:3000/login");
await page.getByLabel(/email/i).fill("admin@resolveiq.local");
await page.getByLabel(/password/i).fill("Admin@12345");
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL("**/dashboard");
await page.getByPlaceholder(/search incidents/i).waitFor();

const VIEWPORTS = [["mobile", 375, 812], ["tablet", 768, 1024], ["desktop", 1280, 800]];
const PAGES = [["dashboard", "/dashboard"], ["incidents", "/incidents"], ["knowledge-base", "/knowledge-base"]];

for (const [vp, width, height] of VIEWPORTS) {
  await page.setViewportSize({ width, height });
  for (const [name, path] of PAGES) {
    await page.goto("http://localhost:3000" + path);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${name}-${vp}.png` });
    console.log("shot", name, vp);
  }
}
await browser.close();
