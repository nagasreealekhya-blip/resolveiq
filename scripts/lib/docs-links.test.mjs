import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { scanMarkdownLinks } from "./docs-links.mjs";

const p = (...parts) => path.resolve(...parts);

test("scanMarkdownLinks checks relative files and images and ignores URLs/anchors", () => {
  const files = [p("/repo/README.md"), p("/repo/docs/guide.md")];
  const text = new Map([
    [p("/repo/README.md"), "[Guide](docs/guide.md) [Web](https://example.com) [Top](#top) ![Shot](docs/shot.png)"],
    [p("/repo/docs/guide.md"), "[Home](../README.md#intro) [Missing](nope.md)"],
  ]);
  const existing = new Set([p("/repo/README.md"), p("/repo/docs/guide.md"), p("/repo/docs/shot.png")]);
  const result = scanMarkdownLinks(files, {
    readText: file => text.get(file) ?? "",
    exists: file => existing.has(file),
  });
  assert.equal(result.files, 2);
  assert.equal(result.checked, 4);
  assert.deepEqual(result.broken.map(b => [b.file, b.target]), [
    [p("/repo/docs/guide.md"), "nope.md"],
  ]);
});

test("scanMarkdownLinks ignores examples inside fenced code blocks", () => {
  const file = p("/repo/docs/guide.md");
  const result = scanMarkdownLinks([file], {
    readText: () => "```md\n[Example](does-not-exist.md)\n```\n[Real](real.md)\n",
    exists: target => target === p("/repo/docs/real.md"),
  });
  assert.equal(result.checked, 1);
  assert.deepEqual(result.broken, []);
});
