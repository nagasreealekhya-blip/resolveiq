import { test, expect } from "@playwright/test";

/**
 * Milestone 1 (10/10): additional E2E coverage for back-office pages and
 * cross-cutting flows that the original specs did not exercise.
 * Read-only where possible so the suite can run against the seeded dev DB
 * repeatedly without drifting its state.
 */

const CREDS = {
  admin: { email: "admin@resolveiq.local", password: "Admin@12345" },
  manager: { email: "manager@resolveiq.local", password: "Manager@123" },
  agent: { email: "agent@resolveiq.local", password: "Agent@12345" },
  employee: { email: "employee@resolveiq.local", password: "Employee@123" },
};

async function login(page: any, who: keyof typeof CREDS) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(CREDS[who].email);
  await page.getByLabel(/password/i).fill(CREDS[who].password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL("**/dashboard");
}

test.describe("back-office pages", () => {
  test("admin: SLA, roles, teams and audit log render", async ({ page }) => {
    await login(page, "admin");
    for (const [path, heading] of [
      ["/admin/sla", /SLA policies/i],
      ["/admin/roles", /roles/i],
      ["/admin/teams", /teams/i],
      ["/admin/audit-logs", /audit/i],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
    }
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
    await expect(page.getByText(CREDS.employee.email)).toBeVisible();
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
