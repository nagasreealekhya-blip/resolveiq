import { test } from "@playwright/test";
import { login, waitForApp } from "./helpers";

/**
 * Cross-browser visual evidence at the three breakpoints.
 *
 * Screenshots are attached to the test result (test-results/, gitignored) and
 * therefore captured for every Playwright project (Chromium, Firefox, WebKit)
 * without committing binary blobs to the repository. Review them from the
 * local test-results folder or the CI artifact when a run fails.
 */
const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];

const PAGES = [
  { name: "dashboard", path: "/dashboard" },
  { name: "incidents", path: "/incidents" },
  { name: "knowledge-base", path: "/knowledge-base" },
];

for (const vp of VIEWPORTS) {
  test(`screenshots: ${vp.name} (${vp.width}px)`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await login(page, "admin");
    for (const p of PAGES) {
      await page.goto(p.path);
      await waitForApp(page);
      // Best effort: a page that keeps a connection open must not fail the capture.
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await testInfo.attach(`${vp.name}-${p.name}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
  });
}
