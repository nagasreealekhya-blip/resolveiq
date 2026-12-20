import { Page } from "@playwright/test";

/**
 * Shared E2E helpers.
 *
 * `waitForApp` waits for React to hydrate (the Providers component sets
 * `data-hydrated` on <html>). Without it, WebKit on a slow host can drop the
 * first click because the handler is not attached yet.
 */

export const CREDS = {
  admin: { email: "admin@resolveiq.local", password: "Admin@12345" },
  manager: { email: "manager@resolveiq.local", password: "Manager@123" },
  agent: { email: "agent@resolveiq.local", password: "Agent@12345" },
  employee: { email: "employee@resolveiq.local", password: "Employee@123" },
};

export async function waitForApp(page: Page) {
  await page.locator('html[data-hydrated="true"]').waitFor({ state: "attached", timeout: 60000 });
}

/**
 * Waits until the authenticated shell is really ready: the /dashboard URL, the document
 * load, and the shell's /auth/me bootstrap. The URL commits first; navigating away in that
 * window aborts the pending navigation or an in-flight token refresh (observed on WebKit).
 */
export async function waitForAuthenticated(page: Page) {
  await page.waitForURL("**/dashboard");
  await page.waitForLoadState("load");
  await page.getByRole("button", { name: /search/i }).first().waitFor({ state: "visible" });
}

export async function login(page: Page, who: keyof typeof CREDS) {
  await page.goto("/login");
  await waitForApp(page);
  await page.getByLabel(/email/i).fill(CREDS[who].email);
  await page.getByLabel(/password/i).fill(CREDS[who].password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await waitForAuthenticated(page);
}
