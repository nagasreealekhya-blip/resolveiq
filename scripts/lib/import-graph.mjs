// Relative-import graph helpers for the web app fitness checks: cycle detection
// and feature-module isolation. Dependency-free so they run in CI without a build.
import path from "node:path";

/** Relative import specifiers used by a source file (static, dynamic, require). */
export function extractRelativeImports(text) {
  const specs = new Set();
  const patterns = [
    /\bfrom\s+["'](\.[^"']+)["']/g,
    /\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
    /\bimport\s+["'](\.[^"']+)["']/g,
    /\brequire\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) specs.add(m[1]);
  return [...specs];
}

const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const INDEXES = ["index.ts", "index.tsx", "index.js"];

/** Resolve a relative specifier against known files (extensionless and directory imports supported). */
export function resolveRelativeImport(fromFile, spec, fileSet) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, ...EXTENSIONS.map(ext => base + ext), ...INDEXES.map(index => path.join(base, index))];
  for (const candidate of candidates) if (fileSet.has(candidate)) return candidate;
  return null;
}

/** Build the directed relative-import graph for a list of absolute file paths. */
export function buildImportGraph(files, readText) {
  const fileSet = new Set(files.map(f => path.resolve(f)));
  const graph = new Map();
  for (const file of fileSet) {
    const specs = extractRelativeImports(readText(file));
    const targets = specs.map(spec => resolveRelativeImport(file, spec, fileSet)).filter(Boolean);
    graph.set(file, [...new Set(targets)]);
  }
  return graph;
}

/** Depth-first cycle detection; one representative path per strongly-connected set. */
export function findCycles(graph) {
  const nodes = [...graph.keys()].sort();
  const color = new Map();
  const stack = [];
  const cycles = [];
  const seen = new Set();
  const visit = node => {
    color.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const cycle = stack.slice(stack.indexOf(next));
        const key = [...cycle].sort().join("|");
        if (!seen.has(key)) { seen.add(key); cycles.push(cycle); }
      } else if (state === 0) visit(next);
    }
    stack.pop();
    color.set(node, 2);
  };
  for (const node of nodes) if ((color.get(node) ?? 0) === 0) visit(node);
  return cycles;
}

function moduleOf(file, modulesDir) {
  const rel = path.relative(modulesDir, file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split(path.sep)[0] || null;
}

/**
 * Cross-module imports under apps/web/modules must go through the target
 * module's public entry (index.ts/index.tsx), never into its internals.
 */
export function checkModuleBoundaries({ modulesDir, graph }) {
  const root = path.resolve(modulesDir);
  const violations = [];
  for (const [from, targets] of graph) {
    const sourceModule = moduleOf(from, root);
    for (const target of targets) {
      const targetModule = moduleOf(target, root);
      if (!targetModule) continue;
      const publicEntries = new Set([
        path.resolve(root, targetModule, "index.ts"),
        path.resolve(root, targetModule, "index.tsx"),
      ]);
      if (sourceModule !== targetModule && !publicEntries.has(path.resolve(target))) {
        violations.push({
          from,
          target,
          reason: `module "${targetModule}" is imported through its internals; import its public index instead`,
        });
      }
    }
  }
  return violations;
}
