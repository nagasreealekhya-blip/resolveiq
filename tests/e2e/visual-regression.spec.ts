import { test, expect } from "@playwright/test";

/**
 * Pixel-level visual regression for the static public auth pages.
 *
 * Why opt-in instead of always-on CI:
 * - toHaveScreenshot baselines are renderer/OS specific (fonts, anti-aliasing).
 *   Baselines committed from a Windows run would fail the Linux CI E2E job
 *   for pixel noise that is not a regression.
 * - Authenticated pages render live data (counts, charts, timestamps) that
 *   changes as E2E specs mutate the database, so they stay as attached
 *   screenshot evidence in visual.spec.ts instead of asserted baselines.
 *
 * Usage (from the repo root, with the web app running):
 *   VISUAL_REGRESSION=1 pnpm --filter @apps/web exec playwright test \
 *     --config ../../playwright.config.ts visual-regression --project=chromium
 *   add --update-snapshots to (re)generate baselines after an intended UI change.
 */
test.skip(process.env.VISUAL_REGRESSION !== "1", "Set VISUAL_REGRESSION=1 to run pixel baselines (baselines are renderer/OS-specific)");
test.skip(({ browserName }) => browserName !== "chromium", "Pixel baselines are generated for chromium only");

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];

const PAGES = [
  { name: "login", path: "/login" },
  { name: "register", path: "/register" },
  { name: "forgot-password", path: "/forgot-password" },
  { name: "reset-password", path: "/reset-password" },
];

for (const vp of VIEWPORTS) {
  for (const p of PAGES) {
    test(`${p.name} @ ${vp.name} (${vp.width}px)`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(p.path);
      await page.waitForLoadState("networkidle");
      await expect(page).toHaveScreenshot(`${p.name}-${vp.name}.png`, { fullPage: true, maxDiffPixelRatio: 0.01 });
    });
  }
}
