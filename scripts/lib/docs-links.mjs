// Relative Markdown link checker shared by scripts/docs-check.mjs and the
// evidence generator. Dependency-free so CI can run it without install.
import fs from "node:fs";
import path from "node:path";

/** README.md plus every Markdown file under docs/ (sorted for determinism). */
export function listMarkdownFiles(rootDir) {
  const files = [path.join(rootDir, "README.md")];
  const walk = dir => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith(".md")) files.push(p);
    }
  };
  walk(path.join(rootDir, "docs"));
  return files.sort();
}

/**
 * Scan relative Markdown links in the given files.
 * External URLs, anchors and inline code are ignored; links inside fenced code
 * blocks are skipped so documentation examples cannot cause false positives.
 */
export function scanMarkdownLinks(files, {
  readText = file => fs.readFileSync(file, "utf8"),
  exists = file => fs.existsSync(file),
} = {}) {
  const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;
  let checked = 0;
  const broken = [];
  for (const file of files) {
    const text = readText(file);
    // Blank fenced code blocks while preserving line endings.
    const withoutFences = text.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, "");
    for (const match of withoutFences.matchAll(linkPattern)) {
      let target = match[1].trim();
      if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1);
      target = target.split(/\s+/)[0];
      if (!target || target.startsWith("#")) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // http(s), mailto, etc.
      const clean = decodeURIComponent(target.split("#")[0].split("?")[0]);
      if (!clean) continue;
      const resolved = path.resolve(path.dirname(file), clean);
      checked++;
      if (!exists(resolved)) broken.push({ file, target });
    }
  }
  return { files: files.length, checked, broken };
}
