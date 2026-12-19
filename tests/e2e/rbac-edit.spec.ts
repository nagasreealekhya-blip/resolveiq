import { test, expect } from "@playwright/test";
import { login } from "./helpers";

/**
 * RBAC editing: an admin creates a role, grants a permission through the
 * roles UI, and the change persists (re-opening the dialog shows it checked).
 * The role is removed through the API at the end so the seeded DB does not
 * accumulate throwaway roles.
 */
test("admin creates a role, edits its permissions and the change persists", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/roles");

  const roleName = `E2E_ROLE_${Date.now()}`;
  await page.getByLabel("New role name").fill(roleName);
  await page.getByRole("button", { name: /create role/i }).click();
  await expect(page.getByText(roleName).first()).toBeVisible();

  const editButton = () => page.getByRole("button", { name: new RegExp(`edit permissions for ${roleName}`, "i") });

  // --- grant one permission ---
  await editButton().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(new RegExp(roleName))).toBeVisible();
  await dialog.getByLabel("Filter permissions").fill("incidents:read");
  const checkbox = dialog.getByRole("checkbox", { name: "incidents:read", exact: true });
  await checkbox.check();
  await dialog.getByRole("button", { name: /^save$/i }).click();
  await expect(page.getByText("Permissions saved")).toBeVisible();

  // --- reopening shows the persisted selection ---
  await editButton().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByLabel("Filter permissions").fill("incidents:read");
  await expect(page.getByRole("dialog").getByRole("checkbox", { name: "incidents:read", exact: true })).toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: /^cancel$/i }).click();

  // --- cleanup through the API (same cookies) ---
  const list = await page.request.get("http://localhost:4000/api/v1/roles?limit=100");
  const role = (await list.json()).data.find((r: any) => r.name === roleName);
  expect(role).toBeTruthy();
  const removed = await page.request.delete(`http://localhost:4000/api/v1/roles/${role.id}`);
  expect(removed.ok()).toBe(true);
});
