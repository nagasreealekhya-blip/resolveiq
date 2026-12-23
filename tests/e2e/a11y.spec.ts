import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { login, waitForApp } from "./helpers";

/**
 * Automated accessibility audit (axe-core) for WCAG 2.x A/AA.
 *
 * This is evidence for the accessibility workstream, not a full manual audit:
 * it catches machine-detectable issues (labels, names, roles, contrast, ARIA).
 * Findings that cannot be fixed yet are documented in docs/testing.md.
 *
 * Run against a live stack:
 *   WEB=http://localhost:3000 pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts a11y
 */

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function scan(page: any) {
  return new AxeBuilder({ page }).withTags(TAGS).analyze();
}

function summarize(name: string, results: any) {
  const lines = results.violations.map(
    (v: any) =>
      `${v.id} [${v.impact}] x${v.nodes.length}: ${v.help}\n  target: ${v.nodes[0]?.target?.join(" ")}\n  html: ${String(v.nodes[0]?.html || "").slice(0, 300)}\n  why: ${v.nodes[0]?.failureSummary?.replace(/\n/g, " ")}`,
  );
  return `${name}: ${results.violations.length} violation type(s)\n${lines.join("\n")}`;
}

test("a11y: public auth pages", async ({ page }) => {
  for (const path of ["/login", "/register", "/forgot-password", "/reset-password"]) {
    await page.goto(path);
    const results = await scan(page);
    expect(results.violations, summarize(path, results)).toEqual([]);
  }
});

test("a11y: authenticated core pages (admin)", async ({ page }) => {
  test.setTimeout(180_000); // many-pages axe scan; the default 60s is a browser-speed limit, not a page issue
  await login(page, "admin");
  // /dashboard renders widgets asynchronously; wait for the heading/data region.
  await page.getByText(/total incidents/i).first().waitFor();
  const paths = ["/dashboard", "/incidents", "/analytics", "/admin/users", "/knowledge-base", "/service-catalog",
    "/service-requests", "/changes", "/problems", "/assets", "/risks", "/notifications", "/profile", "/settings"];
  const failures: string[] = [];
  for (const path of paths) {
    await page.goto(path);
    // Let client-side data settle so the audit sees the rendered page, not a spinner.
    await page.waitForLoadState("networkidle");
    const results = await scan(page);
    if (results.violations.length) failures.push(summarize(path, results));
  }
  expect(failures, failures.join("\n\n")).toEqual([]);
});

test("a11y: admin back-office pages", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "admin");
  const paths = ["/admin/sla", "/admin/roles", "/admin/teams", "/admin/categories", "/admin/priorities",
    "/admin/permissions", "/admin/service-catalog", "/admin/audit-logs"];
  const failures: string[] = [];
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const results = await scan(page);
    if (results.violations.length) failures.push(summarize(path, results));
  }
  expect(failures, failures.join("\n\n")).toEqual([]);
});

/** Scan several paths; a silent redirect to /login means the wrong page was audited. */
async function scanPaths(page: any, paths: string[]) {
  const failures: string[] = [];
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(page.url(), `${path} redirected to the login page`).not.toContain("/login");
    const results = await scan(page);
    if (results.violations.length) failures.push(summarize(path, results));
  }
  expect(failures, failures.join("\n\n")).toEqual([]);
}

test("a11y: admin extras, scorecards, infrastructure and create form", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "admin");
  await scanPaths(page, ["/admin/dashboard", "/admin/settings", "/infrastructure", "/ai-risk",
    "/service-scorecards", "/incidents/new", "/my-incidents", "/"]);
});

test("a11y: manager pages", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "manager");
  await scanPaths(page, ["/manager/dashboard", "/manager/teams", "/manager/performance", "/manager/approvals", "/agent/workload"]);
});

test("a11y: agent pages", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "agent");
  await scanPaths(page, ["/agent/dashboard", "/agent/incidents", "/agent/knowledge-base", "/agent/workload"]);
});

test("a11y: employee pages", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "employee");
  await scanPaths(page, ["/my-incidents", "/dashboard"]);
});

test("a11y: skip link is the first tab stop and moves focus to main", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/incidents");
  // Wait for the shell to actually render: the hydration flag alone is set before route content streams in.
  await page.getByRole("button", { name: /search/i }).first().waitFor({ state: "visible" });
  await waitForApp(page);
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await skip.waitFor({ state: "attached" });
  await page.keyboard.press("Tab");
  // `next dev` renders a focusable dev-tools overlay at the end of <body>; it is not part of the app
  // and does not exist in a production build, so tab past it before asserting on the skip link.
  while ((await page.evaluate(() => document.activeElement?.tagName)) === "NEXTJS-PORTAL") {
    await page.keyboard.press("Tab");
  }
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("a11y: incident and KB detail pages", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "admin");
  // Detail routes have no stable list link for KB (articles expand inline), so
  // resolve real ids through the API with the session cookie (same pattern as rbac-edit.spec.ts).
  const incidents = await (await page.request.get("http://localhost:4000/api/v1/incidents?limit=1")).json();
  const incId = incidents?.data?.[0]?.id;
  test.skip(!incId, "no seeded incidents");
  await page.goto(`/incidents/${incId}`);
  await page.waitForLoadState("networkidle");
  expect((await scan(page)).violations, "incident detail").toEqual([]);

  const kb = await (await page.request.get("http://localhost:4000/api/v1/knowledge-base?limit=1")).json();
  const artId = kb?.data?.[0]?.id;
  test.skip(!artId, "no seeded KB articles");
  await page.goto(`/knowledge-base/${artId}`);
  await page.waitForLoadState("networkidle");
  expect((await scan(page)).violations, "KB article detail").toEqual([]);
});
