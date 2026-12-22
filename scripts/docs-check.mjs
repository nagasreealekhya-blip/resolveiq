// Validates relative Markdown links in README.md and docs/**.md, and that
// every variable in .env.example is documented in docs/configuration.md.
// Catches renamed/missing documents, screenshots and undocumented env vars
// without needing a network.
// Usage: node scripts/docs-check.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listMarkdownFiles, scanMarkdownLinks } from "./lib/docs-links.mjs";
import { missingEnvDocs, parseEnvExample } from "./lib/env-reference.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = listMarkdownFiles(root);
const result = scanMarkdownLinks(files);

for (const { file, target } of result.broken) {
  console.error(`BROKEN LINK ${path.relative(root, file)} -> ${target}`);
}
if (result.broken.length) {
  console.error(`DOCS CHECK FAIL: ${result.broken.length} broken link(s) across ${result.files} Markdown files`);
  process.exit(1);
}

const envKeys = parseEnvExample(fs.readFileSync(path.join(root, ".env.example"), "utf8"));
const configDocPath = path.join(root, "docs", "configuration.md");
if (!fs.existsSync(configDocPath)) {
  console.error("DOCS CHECK FAIL: docs/configuration.md is missing");
  process.exit(1);
}
const missingEnv = missingEnvDocs(envKeys, fs.readFileSync(configDocPath, "utf8"));
for (const key of missingEnv) {
  console.error(`UNDOCUMENTED ENV ${key} (declared in .env.example, missing from docs/configuration.md)`);
}
if (missingEnv.length) {
  console.error(`DOCS CHECK FAIL: ${missingEnv.length} env variable(s) undocumented`);
  process.exit(1);
}

console.log(
  `DOCS CHECK PASS: ${result.checked} relative links across ${result.files} Markdown files, ` +
  `${envKeys.length}/${envKeys.length} .env.example variables documented`,
);
