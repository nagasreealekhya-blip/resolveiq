import { test, expect } from "@playwright/test";
import { login } from "./helpers";

/**
 * SLA admin (bespoke forms): policy create/edit/delete and holiday create/delete.
 * Records use unique names and are removed at the end so the seeded DB does not drift.
 */
test("admin manages SLA policies and holidays", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/sla");
  await expect(page.getByRole("heading", { name: /^SLA Policies$/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^SLA Holidays$/i })).toBeVisible();

  // --- create a policy ---
  const stamp = Date.now();
  const policyName = `E2E SLA ${stamp}`;
  await page.getByRole("button", { name: /\+ new policy/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(policyName);
  await dialog.getByLabel("Response minutes").fill("30");
  await dialog.getByLabel("Resolution minutes").fill("120");
  await dialog.getByLabel("Priority").selectOption("HIGH");
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await expect(page.getByText("Policy created")).toBeVisible();
  const policyRow = page.locator("tr", { hasText: policyName });
  await expect(policyRow).toBeVisible();

  // --- inline validation rejects a resolution target shorter than the response target ---
  await page.getByRole("button", { name: new RegExp(`edit SLA policy ${policyName}`, "i") }).click();
  await dialog.getByLabel("Resolution minutes").fill("10");
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await expect(dialog.getByText(/at least the response target/i)).toBeVisible();

  // --- edit the name ---
  const renamed = `${policyName} updated`;
  await dialog.getByLabel("Name", { exact: true }).fill(renamed);
  await dialog.getByLabel("Resolution minutes").fill("240");
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await expect(page.getByText("Policy updated")).toBeVisible();
  await expect(page.locator("tr", { hasText: renamed })).toBeVisible();

  // --- clearing an optional field actually clears it (explicit null on PATCH) ---
  await page.getByRole("button", { name: new RegExp(`edit SLA policy ${renamed}`, "i") }).click();
  await dialog.getByLabel("Priority").selectOption("");
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await expect(page.locator("tr", { hasText: renamed }).getByRole("cell", { name: "Default", exact: true })).toBeVisible();

  // --- delete the policy ---
  await page.getByRole("button", { name: new RegExp(`delete SLA policy ${renamed}`, "i") }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^delete$/i }).click();
  await expect(page.locator("tr", { hasText: renamed })).toHaveCount(0);

  // --- add and remove a holiday ---
  const holidayName = `E2E Holiday ${stamp}`;
  await page.getByRole("button", { name: /\+ new holiday/i }).click();
  await page.getByRole("dialog").getByLabel("Date").fill("2030-01-01");
  await page.getByRole("dialog").getByLabel("Holiday name").fill(holidayName);
  await page.getByRole("dialog").getByLabel("Region").fill("TEST");
  await page.getByRole("dialog").getByRole("button", { name: /^save$/i }).click();
  await expect(page.getByText("Holiday added")).toBeVisible();
  await expect(page.locator("tr", { hasText: holidayName })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`delete holiday ${holidayName}`, "i") }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^delete$/i }).click();
  await expect(page.locator("tr", { hasText: holidayName })).toHaveCount(0);
});
