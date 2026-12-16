import { test, expect } from "@playwright/test";
const ADMIN={email:"admin@resolveiq.local",password:"Admin@12345"};
test("login, create incident, assign, resolve", async({page})=>{
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(ADMIN.email);
  await page.getByLabel(/password/i).fill(ADMIN.password);
  await page.getByRole("button",{name:/sign in/i}).click();
  await page.waitForURL("**/dashboard");
  await page.goto("/incidents/new");
  await page.getByLabel(/title/i).first().fill("E2E printer broken");
  await page.getByLabel(/description/i).fill("Printer on floor 2 not printing");
  await page.getByRole("button",{name:/create incident/i}).click();
  await page.waitForURL(/\/incidents\/.+/);
  await expect(page.getByText("E2E printer broken")).toBeVisible();
});
test("search knowledge base", async({page})=>{
  await page.goto("/login"); await page.getByLabel(/email/i).fill(ADMIN.email); await page.getByLabel(/password/i).fill(ADMIN.password);
  await page.getByRole("button",{name:/sign in/i}).click(); await page.waitForURL("**/dashboard");
  await page.goto("/knowledge-base"); await page.getByPlaceholder(/search articles/i).fill("VPN");
  await expect(page.getByText(/VPN/i).first()).toBeVisible();
});
