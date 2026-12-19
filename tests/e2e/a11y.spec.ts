import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { login } from "./helpers";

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
