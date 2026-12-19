import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60000,
  use: { baseURL: process.env.WEB || "http://localhost:3000" },
  // Cross-browser matrix: Chromium is the primary target; WebKit guards Safari, Firefox the Gecko engine.
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
