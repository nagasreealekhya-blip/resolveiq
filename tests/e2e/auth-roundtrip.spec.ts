import { test, expect } from "@playwright/test";
import { login, waitForApp, waitForAuthenticated } from "./helpers";

/**
 * Registration -> forgot-password -> reset-password -> login round trip.
 *
 * The reset token is only returned by the API in non-production (production
 * delivers it by email), which is exactly how the dev/E2E stack runs.
 * A throwaway account is created and deleted at the end so the seeded DB does
 * not drift.
 */
test("register, request a reset, set a new password and log in with it", async ({ page }) => {
  const stamp = Date.now();
  const email = `e2e-reset-${stamp}@resolveiq.local`;
  const firstPassword = "First@12345";
  const newPassword = "Second@12345";

  // --- register a throwaway account (auto signs in) ---
  await page.goto("/register");
  await waitForApp(page);
  await page.getByLabel(/first name/i).fill("E2E");
  await page.getByLabel(/last name/i).fill("Reset");
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/password \(min 8\)/i).fill(firstPassword);
  await page.getByRole("button", { name: /^register$/i }).click();
  await waitForAuthenticated(page);

  // --- sign out so the reset is the only way back in ---
  await page.getByRole("button", { name: /^logout$/i }).click();
  await page.waitForURL("**/login**");

  // --- request the reset; dev mode surfaces the token ---
  await page.goto("/forgot-password");
  await waitForApp(page);
  await page.getByLabel(/^email$/i).fill(email);
  await page.getByRole("button", { name: /request reset/i }).click();
  await expect(page.getByText(/reset requested/i)).toBeVisible();
  const token = (await page.locator("code").first().textContent())?.trim() || "";
  expect(token).toMatch(/^[a-f0-9]{64}$/);

  // --- redeem it on the reset page ---
  await page.goto(`/reset-password?token=${token}`);
  await waitForApp(page);
  await page.getByLabel(/new password/i).fill(newPassword);
  await page.getByRole("button", { name: /^reset$/i }).click();
  await expect(page.getByText(/password updated/i)).toBeVisible();

  // --- the old password is rejected, the new one signs in ---
  await page.goto("/login");
  await waitForApp(page);
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(firstPassword);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByText(/invalid credentials/i)).toBeVisible();
  await page.getByLabel(/password/i).fill(newPassword);
  await page.getByRole("button", { name: /sign in/i }).click();
  await waitForAuthenticated(page);

  // --- the reset revoked the old session; sign out and clean up ---
  await page.getByRole("button", { name: /^logout$/i }).click();
  await page.waitForURL("**/login**");

  await login(page, "admin");
  await page.goto("/admin/users");
  await page.getByPlaceholder("Search…", { exact: true }).fill(email);
  const row = page.locator("tr", { hasText: email });
  await row.getByRole("button", { name: /^delete/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^delete$/i }).click();
  await expect(page.locator("tr", { hasText: email })).toHaveCount(0);
});
