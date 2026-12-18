import { test, expect } from "@playwright/test";

const CREDS = {
  admin: { email: "admin@resolveiq.local", password: "Admin@12345" },
  manager: { email: "manager@resolveiq.local", password: "Manager@123" },
  agent: { email: "agent@resolveiq.local", password: "Agent@12345" },
  employee: { email: "employee@resolveiq.local", password: "Employee@123" },
};

async function login(page:any, who:keyof typeof CREDS){
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(CREDS[who].email);
  await page.getByLabel(/password/i).fill(CREDS[who].password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL("**/dashboard");
}

for (const role of Object.keys(CREDS) as (keyof typeof CREDS)[]){
  test(`${role} can login and reach dashboard`, async ({ page }) => {
    await login(page, role);
    await expect(page.getByText(/total incidents/i).first()).toBeVisible();
  });
}

test("employee cannot see admin navigation", async ({ page }) => {
  await login(page, "employee");
  await expect(page.getByRole("link", { name: /^users$/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /audit logs/i })).toHaveCount(0);
});

test("admin can open user management", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/users");
  await expect(page.getByText(/admin@resolveiq\.local/).first()).toBeVisible();
});

test("incident lifecycle: create, comment, status", async ({ page }) => {
  await login(page, "employee");
  await page.goto("/incidents/new");
  const title = "E2E printer broken " + Date.now();
  await page.getByLabel(/title/i).first().fill(title);
  await page.getByLabel(/description/i).fill("Printer on floor 2 not printing");
  await page.getByRole("button", { name: /create incident/i }).click();
  await page.waitForURL(/\/incidents\/.+/);
  await expect(page.getByText(title)).toBeVisible();
  await page.getByPlaceholder(/write a comment/i).fill("E2E comment from playwright");
  await page.getByRole("button", { name: /add comment/i }).click();
  await expect(page.getByText("E2E comment from playwright")).toBeVisible();
});

test("agent queue loads incidents", async ({ page }) => {
  await login(page, "agent");
  await page.goto("/agent/incidents");
  await expect(page.getByText(/incidents/i).first()).toBeVisible();
});

test("manager approvals page loads", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/manager/approvals");
  await expect(page.getByText(/approvals/i).first()).toBeVisible();
});

test("search knowledge base and vote helpful", async ({ page }) => {
  await login(page, "employee");
  await page.goto("/knowledge-base");
  await page.getByPlaceholder(/search articles/i).fill("VPN");
  await expect(page.getByText(/VPN/i).first()).toBeVisible();
  await page.getByRole("button", { name: /helpful/i }).first().click();
});

test("mobile navigation drawer opens, navigates and closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "agent");
  const drawer = page.getByRole("dialog", { name: /navigation/i });
  await expect(drawer).toHaveCount(0);
  await page.getByRole("button", { name: /open menu/i }).click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: /knowledge base/i }).click();
  await page.waitForURL("**/knowledge-base");
  await expect(drawer).toHaveCount(0);
});

test("asset and risk registers work for a manager", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/assets");
  await expect(page.getByRole("heading", { name: /^assets$/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /\+ new/i })).toBeVisible();
  // Relationship selectors load real candidates instead of asking for a UUID.
  await page.getByRole("button", { name: /\+ new/i }).click();
  await expect(page.getByLabel("Assigned user").locator("option", { hasText: /system admin/i })).toHaveCount(1);
  await expect(page.getByLabel("Team").locator("option", { hasText: /service desk/i })).toHaveCount(1);
  await page.getByRole("button", { name: /^cancel$/i }).click();

  await page.goto("/risks");
  await expect(page.getByRole("heading", { name: /^risks$/i })).toBeVisible();
  const title = "E2E risk " + Date.now();
  await page.getByRole("button", { name: /\+ new/i }).click();
  await page.getByLabel(/^title$/i).fill(title);
  await page.getByLabel("Likelihood (1-5)", { exact: true }).fill("4");
  await page.getByLabel("Impact (1-5)", { exact: true }).fill("4");
  await page.getByRole("button", { name: /^save$/i }).click();
  // Server-computed score: 4x4 = 16 -> CRITICAL band, rendered in the register.
  await expect(page.getByRole("cell", { name: title })).toBeVisible();
  await expect(page.getByText("16").first()).toBeVisible();
});

test("infrastructure status is available to a manager", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/infrastructure");
  await expect(page.getByText(/live platform status/i)).toBeVisible();
  await expect(page.getByText(/operational counts/i)).toBeVisible();
  await expect(page.getByText(/database/i).first()).toBeVisible();
});

test("predictive AI risk page loads for an employee", async ({ page }) => {
  await login(page, "employee");
  await page.goto("/ai-risk");
  await expect(page.getByRole("heading", { name: /predictive incident risk/i })).toBeVisible();
});

test("employee can browse the service catalog and submit a request", async ({ page }) => {
  await login(page, "employee");
  await page.goto("/service-catalog");
  await expect(page.getByRole("heading", { name: /service catalog/i })).toBeVisible();
  const card = page.locator("div.rounded-xl", { hasText: "Password reset" }).first();
  await card.getByRole("button", { name: /^request$/i }).click();
  await page.getByLabel(/details/i).fill("E2E catalog request " + Date.now());
  await page.getByRole("button", { name: /submit request/i }).click();
  await expect(page.getByText(/request submitted/i)).toBeVisible();
});

test("manager can manage the service catalog", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/admin/service-catalog");
  await expect(page.getByRole("heading", { name: /service catalog/i })).toBeVisible();
  await expect(page.getByText("Laptop request")).toBeVisible();
});

test("unauthenticated user redirected to login", async ({ page }) => {
  await page.goto("/dashboard");
  await page.waitForURL("**/login**");
  await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
});
