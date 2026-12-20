import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";
import { login } from "./helpers";

/**
 * Attachment round trip: upload a text file to an incident, then download it
 * and assert the bytes are unchanged. Covers multer -> storage -> authorized
 * stream download (the storage abstraction is local by default, S3 when set).
 */
test("upload an attachment to an incident and download it unchanged", async ({ page }, testInfo) => {
  await login(page, "employee");

  await page.goto("/incidents/new");
  const title = `E2E attachment ${Date.now()}`;
  await page.getByLabel(/title/i).first().fill(title);
  await page.getByLabel(/description/i).fill("Attachment round trip");
  await page.getByRole("button", { name: /create incident/i }).click();
  await page.waitForURL(/\/incidents\/.+/);

  // A real file on disk (text/plain is on the upload allow-list).
  const filePath = testInfo.outputPath("e2e-attachment.txt");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const content = `attachment body ${Date.now()}`;
  fs.writeFileSync(filePath, content);
  const fileName = path.basename(filePath);

  await page.locator('input[type="file"]').setInputFiles(filePath);
  await expect(page.getByText(new RegExp(fileName.replace(/\./g, "\\."))).first()).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: /^download$/i }).first().click(),
  ]);
  expect(download.suggestedFilename()).toBe(fileName);
  const saved = await download.path();
  expect(fs.readFileSync(saved!, "utf8")).toBe(content);
});
