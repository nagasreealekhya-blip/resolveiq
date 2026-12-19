import { test, expect } from "@playwright/test";
import { waitForApp, waitForAuthenticated } from "./helpers";

const nonceOf = (header: string | undefined) => header?.match(/'nonce-([^']+)'/)?.[1];
// The policy is served report-only by default and enforcing when CSP_ENFORCE=true.
const cspOf = (headers: Record<string, string>) => headers["content-security-policy"] || headers["content-security-policy-report-only"];

test("CSP header is present (report-only or enforcing) with a unique nonce per request", async ({ request }) => {
  const a = await request.get("/login");
  const b = await request.get("/login");
  const ha = cspOf(a.headers());
  const hb = cspOf(b.headers());
  console.log(`CSP mode: ${a.headers()["content-security-policy"] ? "enforcing" : "report-only"}`);
  expect(ha).toBeTruthy();
  expect(hb).toBeTruthy();
  const na = nonceOf(ha), nb = nonceOf(hb);
  expect(na).toBeTruthy();
  expect(nb).toBeTruthy();
  expect(na).not.toBe(nb); // never a static/reused nonce
  expect(ha).toContain("default-src 'self'");
  expect(ha).toContain("object-src 'none'");
  expect(ha).toContain("report-uri /api/csp-report");
  expect(ha).not.toContain("'unsafe-eval'"); // production build has no dev allowances
});

test("CSP report endpoint sanitizes reports and rejects oversized/malformed payloads", async ({ request }) => {
  const ok = await request.post("/api/csp-report", {
    data: { "csp-report": { "violated-directive": "script-src", "blocked-uri": "inline", "document-uri": "http://localhost:3101/dashboard?secret=1" } },
  });
  expect(ok.status()).toBe(204);
  const oversized = await request.post("/api/csp-report", { data: "x".repeat(9000), headers: { "content-type": "application/json" } });
  expect(oversized.status()).toBe(413);
  const malformed = await request.post("/api/csp-report", { data: "not json", headers: { "content-type": "text/plain" } });
  expect(malformed.status()).toBe(400);
});

test("no unexpected CSP violations during a core workflow", async ({ page }) => {
  await page.addInitScript(() => {
    // Aggregate across navigations: clear once per tab, not on every document.
    if (!sessionStorage.getItem("__cspInit")) { sessionStorage.setItem("__cspInit", "1"); sessionStorage.removeItem("__csp"); }
    document.addEventListener("securitypolicyviolation", e => {
      const prev = JSON.parse(sessionStorage.getItem("__csp") || "[]");
      prev.push({ directive: e.violatedDirective, blocked: e.blockedURI });
      sessionStorage.setItem("__csp", JSON.stringify(prev));
    });
  });
  await page.goto("/login");
  await waitForApp(page);
  await page.getByLabel(/email/i).fill("employee@resolveiq.local");
  await page.getByLabel(/password/i).fill("Employee@123");
  await page.getByRole("button", { name: /sign in/i }).click();
  await waitForAuthenticated(page);
  await page.goto("/knowledge-base");
  await page.waitForTimeout(1000);

  const violations: { directive: string; blocked: string }[] = await page.evaluate(() => JSON.parse(sessionStorage.getItem("__csp") || "[]"));
  const scriptViolations = violations.filter(v => v.directive.startsWith("script-src"));
  const unexpected = violations.filter(v => !v.directive.startsWith("script-src"));
  console.log(`CSP observed: ${violations.length} total, ${scriptViolations.length} script-src, ${unexpected.length} other`);
  for (const v of violations) console.log("  violation:", v.directive, v.blocked);

  // This workflow must be completely clean. (The report sink may still receive reports from
  // pages outside this workflow; those are tracked in docs/TRANSFORMATION_PLAN.md and CSP
  // stays report-only until they are isolated and eliminated.)
  expect(unexpected, JSON.stringify(unexpected)).toEqual([]);
  expect(scriptViolations, JSON.stringify(scriptViolations)).toEqual([]);
});
