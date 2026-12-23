import { test, expect } from "@playwright/test";
import { login as appLogin, waitForApp, waitForAuthenticated } from "./helpers";

/**
 * Keyboard-only and responsive evidence for the UX workstream.
 * - keyboard: login, sidebar navigation and incident search with no mouse,
 *   plus dialog focus trap / Escape / focus restore.
 * - responsive: no horizontal overflow at mobile/tablet/desktop on core routes,
 *   drawer only below the md breakpoint.
 */

const CREDS = { email: "admin@resolveiq.local", password: "Admin@12345" };

const login = (page: any) => appLogin(page, "admin");

/** Press Tab until the focused element's accessible text/placeholder contains `needle`. */
async function tabUntil(page: any, needle: string, max = 120) {
  const target = needle.toLowerCase();
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const hit = await page.evaluate((n: string) => {
      const el = document.activeElement as HTMLElement | null;
      const text = [el?.getAttribute("aria-label"), el?.getAttribute("placeholder"), el?.textContent].filter(Boolean).join(" ").toLowerCase();
      return text.includes(n);
    }, target);
    if (hit) return true;
  }
  return false;
}

/** Tab until a LINK whose exact text is `name` is focused (avoids matching "My Incidents" or a search box). */
async function tabToLink(page: any, name: string, max = 120) {
  const want = name.toLowerCase();
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate((w: string) => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && el.tagName === "A" && (el.textContent || "").trim().toLowerCase() === w;
    }, want)) return true;
  }
  return false;
}

test("keyboard only: sign in, navigate to incidents and search", async ({ page, browserName }) => {
  // Safari's default Tab order only reaches form controls, not links (Full Keyboard Access is
  // an OS setting). Form-control keyboard access still runs on WebKit via the other UX tests.
  test.skip(browserName === "webkit", "WebKit/Safari does not tab to links by default; covered on Chromium and Firefox.");
  await page.goto("/login");
  await waitForApp(page);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(/email/i)).toBeFocused();
  await page.keyboard.type(CREDS.email);
  await page.keyboard.press("Tab");
  await page.keyboard.type(CREDS.password);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /sign in/i })).toBeFocused();
  await page.keyboard.press("Enter");
  await waitForAuthenticated(page);

  expect(await tabToLink(page, "Incidents")).toBe(true);
  await page.keyboard.press("Enter");
  await page.waitForURL("**/incidents");

  expect(await tabUntil(page, "search")).toBe(true);
  await page.keyboard.press("Enter");
  const palette = page.getByRole("combobox", { name: "Search" });
  await expect(palette).toBeFocused();
  await page.keyboard.type("printer");
  // Scope to the palette listbox: page filters behind the dialog also contain option roles.
  const firstResult = page.getByRole("listbox", { name: "Search results" }).getByRole("option").first();
  // This waits on a debounce plus an API round-trip, not just rendering: the default 5 s expect
  // timeout flaked once in 3 full parallel runs (measured 2026-12-22), so allow the network slack.
  await expect(firstResult).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/incidents\/.+/);
});

test("dialog: focus moves in, Tab is trapped, Escape closes and restores focus", async ({ page }) => {
  await login(page);
  await page.goto("/admin/categories");
  await expect(page.getByRole("heading", { name: /incident categories/i })).toBeVisible();

  expect(await tabUntil(page, "+ new")).toBe(true);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // The first form control receives focus, not the close button.
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(["INPUT", "SELECT", "TEXTAREA"]).toContain(focusedTag);

  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // Focus returns to the trigger.
  expect(await page.evaluate(() => document.activeElement?.textContent?.toLowerCase().includes("+ new"))).toBe(true);
});

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];

for (const vp of VIEWPORTS) {
  test(`responsive: ${vp.name} (${vp.width}px) has no horizontal overflow and the right navigation`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await login(page);
    for (const path of ["/dashboard", "/incidents", "/knowledge-base"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} overflows at ${vp.width}px`).toBeLessThanOrEqual(1);
    }
    const openMenu = page.getByRole("button", { name: /open menu/i });
    const sidebarNav = page.getByRole("navigation", { name: /main navigation/i }).first();
    if (vp.width < 768) {
      await expect(openMenu).toBeVisible();
      await openMenu.click();
      await expect(page.getByRole("dialog", { name: /navigation/i })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: /navigation/i })).toHaveCount(0);
    } else {
      await expect(openMenu).toBeHidden();
      await expect(sidebarNav).toBeVisible();
    }
  });
}

test("command palette: Ctrl/Cmd+K opens, filters and navigates with the keyboard", async ({ page, browserName }) => {
  await login(page);
  await waitForAuthenticated(page);
  await page.keyboard.press(browserName === "webkit" ? "Meta+k" : "Control+k");
  const input = page.getByRole("combobox", { name: "Search" });
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill("analytics");
  await expect(page.getByRole("option", { name: /Analytics/ }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/analytics/);
});
