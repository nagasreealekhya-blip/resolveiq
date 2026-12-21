// Validates relative Markdown links in README.md and docs/**.md.
// Catches renamed/missing documents and screenshots without needing a network.
// Usage: node scripts/docs-check.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [path.join(root, "README.md")];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith(".md")) files.push(p);
  }
}
walk(path.join(root, "docs"));

let failures = 0;
let checked = 0;
const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  for (const match of text.matchAll(linkPattern)) {
    let target = match[1].trim();
    if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1);
    target = target.split(/\s+/)[0];
    if (!target || target.startsWith("#")) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // http(s), mailto, etc.
    const clean = decodeURIComponent(target.split("#")[0].split("?")[0]);
    if (!clean) continue;
    const resolved = path.resolve(path.dirname(file), clean);
    checked++;
    if (!fs.existsSync(resolved)) {
      failures++;
      console.error(`BROKEN LINK ${path.relative(root, file)} -> ${target}`);
    }
  }
}

if (failures) {
  console.error(`DOCS CHECK FAIL: ${failures} broken link(s) across ${files.length} Markdown files`);
  process.exit(1);
}
console.log(`DOCS CHECK PASS: ${checked} relative links across ${files.length} Markdown files`);
