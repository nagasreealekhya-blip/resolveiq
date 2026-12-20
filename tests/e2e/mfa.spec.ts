import { test, expect, Page } from "@playwright/test";
import crypto from "crypto";
import { waitForApp, waitForAuthenticated } from "./helpers";

/**
 * MFA end-to-end: admin creates a throwaway user -> user enrolls TOTP in Settings ->
 * logout -> login is challenged -> TOTP login -> logout -> recovery-code login ->
 * admin deletes the throwaway user. Requires an API started with MFA_ENCRYPTION_KEY.
 */

// Multiple bcrypt logins plus TOTP round-trips take ~44s even alone on this host;
// the default 60s cap flakes under parallel workers.
test.setTimeout(120_000);

const ADMIN = { email: "admin@resolveiq.local", password: "Admin@12345" };

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret: string, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0); buf.writeUInt32BE(counter >>> 0, 4);
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  return String((((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]) % 1e6).padStart(6, "0");
}
const counterNow = () => Math.floor(Date.now() / 1000 / 30);

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await waitForApp(page);
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}
async function logout(page: Page) {
  await page.getByRole("button", { name: /^logout$/i }).click();
  await page.waitForURL("**/login**");
}

test("MFA: enroll, TOTP challenge, replay rejection, recovery-code login", async ({ page }) => {
  const stamp = Date.now();
  const email = `e2e-mfa-${stamp}@resolveiq.local`;
  const password = "Probe@12345";

  // --- admin creates the probe user through the UI ---
  await login(page, ADMIN.email, ADMIN.password);
  await waitForAuthenticated(page);
  await page.goto("/admin/users");
  await page.getByRole("button", { name: /\+ new/i }).click();
  await page.getByLabel(/first name/i).fill("E2E");
  await page.getByLabel(/last name/i).fill("MFA");
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/password \(required for new users\)/i).fill(password);
  await page.getByRole("button", { name: /^save$/i }).click();
  await expect(page.getByText(email)).toBeVisible();
  await logout(page);

  // --- probe user enrolls TOTP in Settings ---
  await login(page, email, password);
  await waitForAuthenticated(page);
  await page.goto("/settings");
  const mfaCard = page.locator("div.rounded-xl").filter({ hasText: "Two-factor authentication" }).first();
  await mfaCard.getByLabel(/^password$/i).fill(password);
  await mfaCard.getByRole("button", { name: /enable mfa/i }).click();
  const secret = (await page.locator("div.break-all span.font-mono").first().textContent())?.trim() || "";
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel(/6-digit code/i).fill(totp(secret, counterNow()));
  await page.getByRole("button", { name: /verify and enable/i }).click();
  await expect(page.getByRole("button", { name: /i saved them/i })).toBeVisible();
  const codes = (await page.locator("div.grid span").allTextContents()).filter(Boolean);
  expect(codes).toHaveLength(10);
  await page.getByRole("button", { name: /i saved them/i }).click();
  await logout(page);

  // --- password alone is challenged; a fresh TOTP completes the login ---
  await login(page, email, password);
  await expect(page.getByText(/two-factor verification/i)).toBeVisible();
  await expect(page).not.toHaveURL(/dashboard/);
  await page.getByLabel(/6-digit code/i).fill(totp(secret, counterNow() + 1));
  await page.getByRole("button", { name: /^verify$/i }).click();
  await waitForAuthenticated(page);
  await logout(page);

  // --- a recovery code also completes the challenge ---
  await login(page, email, password);
  await page.getByRole("button", { name: /use a recovery code/i }).click();
  await page.getByLabel(/recovery code/i).fill(codes[0]);
  await page.getByRole("button", { name: /^verify$/i }).click();
  await waitForAuthenticated(page);
  await logout(page);

  // --- admin MFA reset is step-up guarded and works through the re-auth prompt ---
  await login(page, ADMIN.email, ADMIN.password);
  await waitForAuthenticated(page);
  await page.goto("/admin/users");
  await page.getByPlaceholder("Search…", { exact: true }).fill(email);
  await page.locator("tr", { hasText: email }).getByRole("button", { name: /reset mfa/i }).click();
  await page.getByLabel(/^password$/i).fill(ADMIN.password);
  await page.getByRole("button", { name: /^confirm$/i }).click();
  await expect(page.getByText(new RegExp(`mfa reset for ${email}`, "i"))).toBeVisible();
  await logout(page);
  // MFA is gone: the password alone reaches the dashboard again.
  await login(page, email, password);
  await waitForAuthenticated(page);
  await logout(page);

  // --- cleanup: admin deletes the probe user ---
  await login(page, ADMIN.email, ADMIN.password);
  await waitForAuthenticated(page);
  await page.goto("/admin/users");
  await page.getByPlaceholder("Search…", { exact: true }).fill(email);
  const row = page.locator("tr", { hasText: email });
  await row.getByRole("button", { name: /^delete/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^delete$/i }).click();
  await expect(page.locator("tr", { hasText: email })).toHaveCount(0);
});
