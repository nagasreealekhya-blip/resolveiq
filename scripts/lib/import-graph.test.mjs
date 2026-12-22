import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  buildImportGraph, checkModuleBoundaries, extractRelativeImports, findCycles, resolveRelativeImport,
} from "./import-graph.mjs";

const p = (...parts) => path.resolve(...parts);

test("extractRelativeImports finds static, dynamic and require imports but ignores packages", () => {
  const specs = extractRelativeImports(`
    import a from "./a";
    import { b } from "../b";
    import "./side-effect";
    const c = import("./c");
    const d = require('./d');
    import React from "react";
    export * from "./e";
  `);
  assert.deepEqual(specs.sort(), ["../b", "./a", "./c", "./d", "./e", "./side-effect"]);
});

test("resolveRelativeImport resolves extensionless, extension and directory imports", () => {
  const files = new Set([p("/app/ui.tsx"), p("/app/lib.ts"), p("/app/mod/index.ts")]);
  assert.equal(resolveRelativeImport(p("/app/page.tsx"), "./ui", files), p("/app/ui.tsx"));
  assert.equal(resolveRelativeImport(p("/app/page.tsx"), "./lib", files), p("/app/lib.ts"));
  assert.equal(resolveRelativeImport(p("/app/page.tsx"), "./mod", files), p("/app/mod/index.ts"));
  assert.equal(resolveRelativeImport(p("/app/page.tsx"), "./missing", files), null);
});

test("findCycles detects a cycle and ignores acyclic graphs", () => {
  const cyclic = new Map([
    [p("/a.ts"), [p("/b.ts")]],
    [p("/b.ts"), [p("/c.ts")]],
    [p("/c.ts"), [p("/a.ts")]],
  ]);
  const cycles = findCycles(cyclic);
  assert.equal(cycles.length, 1);
  assert.deepEqual([...cycles[0]].sort(), [p("/a.ts"), p("/b.ts"), p("/c.ts")]);
  assert.deepEqual(findCycles(new Map([[p("/a.ts"), [p("/b.ts")]], [p("/b.ts"), []]])), []);
});

test("findCycles reports a self-import as a cycle", () => {
  const cycles = findCycles(new Map([[p("/a.ts"), [p("/a.ts")]]]));
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0], [p("/a.ts")]);
});

test("checkModuleBoundaries allows public index imports and app routes, flags internals", () => {
  const modulesDir = p("/web/modules");
  const graph = new Map([
    [p("/web/app/page.tsx"), [p("/web/modules/workflows/index.ts")]],
    [p("/web/modules/workflows/index.ts"), [p("/web/modules/workflows/WorkflowsAdmin.tsx")]],
    [p("/web/modules/workflows/WorkflowsAdmin.tsx"), [p("/web/components/ui.tsx"), p("/web/modules/categories/index.ts")]],
    [p("/web/modules/categories/index.ts"), [p("/web/modules/categories/CategoriesAdmin.tsx")]],
  ]);
  assert.deepEqual(checkModuleBoundaries({ modulesDir, graph }), []);

  const bad = new Map([
    [p("/web/modules/workflows/WorkflowsAdmin.tsx"), [p("/web/modules/categories/CategoriesAdmin.tsx")]],
    [p("/web/app/page.tsx"), [p("/web/modules/workflows/WorkflowsAdmin.tsx")]],
  ]);
  const violations = checkModuleBoundaries({ modulesDir, graph: bad });
  assert.equal(violations.length, 2);
  assert.match(violations[0].reason, /internals/);
  assert.match(violations[1].reason, /internals/);
});

test("buildImportGraph resolves relative targets and ignores unknown files", () => {
  const files = [p("/app/a.ts"), p("/app/b.ts")];
  const texts = new Map([[p("/app/a.ts"), `import { b } from "./b"; import x from "./missing";`], [p("/app/b.ts"), ""]]);
  const graph = buildImportGraph(files, f => texts.get(f) ?? "");
  assert.deepEqual(graph.get(p("/app/a.ts")), [p("/app/b.ts")]);
  assert.deepEqual(graph.get(p("/app/b.ts")), []);
});
