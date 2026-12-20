import { test, expect } from "@playwright/test";
import { CREDS, login } from "./helpers";

/**
 * Milestone 1 (10/10): additional E2E coverage for back-office pages and
 * cross-cutting flows that the original specs did not exercise.
 * Read-only where possible so the suite can run against the seeded dev DB
 * repeatedly without drifting its state.
 */

test.describe("back-office pages", () => {
  test("admin: SLA, roles, teams and audit log render", async ({ page }) => {
    await login(page, "admin");
    for (const [path, heading] of [
      ["/admin/sla", /SLA policies/i],
      ["/admin/roles", /roles/i],
      ["/admin/teams", /teams/i],
      ["/admin/audit-logs", /audit/i],
      ["/ai-evaluation", /AI Evaluation/i],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
    }
  });

  test("admin: a workflow automation rule can be created and deleted", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/workflows");
    await expect(page.getByRole("heading", { name: /workflow automation/i })).toBeVisible();
    const name = "E2E audit rule " + Date.now();
    await page.getByLabel(/^name/i).fill(name);
    await page.getByLabel(/condition field/i).selectOption("priority");
    await page.getByLabel(/condition value/i).fill("HIGH");
    await page.getByLabel(/^action/i).selectOption("audit_event");
    await page.getByLabel(/^message/i).fill("noted by e2e");
    await page.getByRole("button", { name: /create rule/i }).click();
    await expect(page.getByRole("cell", { name })).toBeVisible();
    await page.getByRole("row", { name: new RegExp(name) }).getByRole("button", { name: /delete/i }).click();
    await expect(page.getByRole("cell", { name })).toHaveCount(0);
  });

  test("notifications page loads with its actions", async ({ page }) => {
    await login(page, "agent");
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: /notifications/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /mark all read/i })).toBeVisible();
  });

  test("profile shows the account and active sessions", async ({ page }) => {
    await login(page, "employee");
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: /^profile$/i })).toBeVisible();
    await expect(page.getByText(CREDS.employee.email, { exact: true })).toBeVisible();
    await expect(page.getByText(/active sessions/i)).toBeVisible();
    await expect(page.getByText(/session .* expires/i).first()).toBeVisible();
  });

  test("analytics and scorecards render", async ({ page }) => {
    await login(page, "manager");
    for (const path of ["/analytics", "/service-scorecards"]) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
    }
  });

  test("agent can open the problem and change registers", async ({ page }) => {
    await login(page, "agent");
    for (const path of ["/problems", "/changes"]) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
    }
  });

  test("incident list filters by status and priority", async ({ page }) => {
    await login(page, "agent");
    await page.goto("/incidents");
    await page.getByLabel("Status filter").selectOption("OPEN");
    await page.getByLabel("Priority filter").selectOption("HIGH");
    await expect(page.getByLabel("Status filter")).toHaveValue("OPEN");
    await expect(page.getByLabel("Priority filter")).toHaveValue("HIGH");
    await expect(page.getByText(/something went wrong|failed to load/i)).toHaveCount(0);
  });

  test("public auth pages render their forms", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("button").first()).toBeVisible();
    await page.goto("/forgot-password");
    await expect(page.getByLabel(/email/i)).toBeVisible();
  });

  test("logout ends the session and returns to login", async ({ page }) => {
    await login(page, "employee");
    await page.getByRole("button", { name: /^logout$/i }).click();
    await page.waitForURL("**/login");
    await page.goto("/dashboard");
    await page.waitForURL("**/login**");
  });
});
