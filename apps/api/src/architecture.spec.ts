import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { dirname, join, relative, resolve } from "path";

/**
 * Architectural dependency rules (ADR 0006). Scans the API sources and fails on
 * a layering violation, so the rule is enforced rather than aspirational.
 */
const SRC = __dirname;
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const sources = walk(SRC).filter(f => f.endsWith(".ts") && !f.endsWith(".spec.ts") && !f.includes(`${join("", "dist")}`));
const read = (f: string) => readFileSync(f, "utf8");
const rel = (f: string) => relative(SRC, f).replace(/\\/g, "/");

/** Resolve a relative import specifier to a source file on disk (.ts or /index.ts). */
function resolveImport(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec);
  for (const candidate of [base + ".ts", join(base, "index.ts")]) if (existsSync(candidate)) return candidate;
  return null;
}

/** Directed file import graph (relative imports only - packages are external). */
function importGraph(files: string[]): Map<string, string[]> {
  const set = new Set(files);
  const graph = new Map<string, string[]>();
  for (const f of files) {
    const text = read(f);
    const specs = [
      ...[...text.matchAll(/from\s+["'](\.[^"']+)["']/g)].map(m => m[1]),
      ...[...text.matchAll(/import\s+["'](\.[^"']+)["']/g)].map(m => m[1]),
      ...[...text.matchAll(/require\(\s*["'](\.[^"']+)["']\s*\)/g)].map(m => m[1]),
    ];
    const targets = specs.map(s => resolveImport(f, s)).filter((t): t is string => !!t && set.has(t));
    graph.set(f, [...new Set(targets)]);
  }
  return graph;
}

/** Depth-first search for import cycles, one representative per set of nodes. */
function findCyclesIn(graph: Map<string, string[]>, files: string[]): string[][] {
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seen = new Set<string>();
  const visit = (n: string) => {
    color.set(n, 1); stack.push(n);
    for (const m of graph.get(n) ?? []) {
      const c = color.get(m) ?? 0;
      if (c === 1) {
        const cycle = stack.slice(stack.indexOf(m));
        const key = [...cycle].sort().join("|");
        if (!seen.has(key)) { seen.add(key); cycles.push(cycle); }
      } else if (c === 0) visit(m);
    }
    stack.pop(); color.set(n, 2);
  };
  for (const f of files) if ((color.get(f) ?? 0) === 0) visit(f);
  return cycles;
}
function findCycles(files: string[]): string[][] { return findCyclesIn(importGraph(files), files); }

describe("architecture dependency rules", () => {
  it("scans the source tree", () => {
    expect(sources.length).toBeGreaterThan(50);
  });

  it("services never import controllers", () => {
    const offenders = sources
      .filter(f => f.endsWith(".service.ts"))
      .filter(f => /from\s+["'][^"']*controller["']/.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("common/ never imports feature modules", () => {
    const feature = /from\s+["']\.\.\/(ai|analytics|auth|domain|incidents|mfa|misc|ops|users)\//;
    const offenders = sources
      .filter(f => rel(f).startsWith("common/"))
      .filter(f => feature.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("only Nest module files wire controllers (services/helpers never import them)", () => {
    const offenders = sources
      .filter(f => !f.endsWith(".module.ts") && !f.endsWith(".controller.ts"))
      .filter(f => /from\s+["'][^"']*\.controller["']/.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("controllers delegate to services instead of querying Prisma directly", () => {
    // Ratchet: this is the remaining debt ledger. Extract one controller, remove it here.
    // A new controller that calls this.db fails immediately.
    const ALLOWED = new Set<string>([]);
    const offenders = sources
      .filter(f => f.endsWith(".controller.ts"))
      .filter(f => /this\.db\./.test(read(f)))
      .map(rel)
      .filter(f => !ALLOWED.has(f));
    expect(offenders).toEqual([]);
  });

  it("has no circular imports", () => {
    // A cycle between files makes Nest module wiring order-dependent and hides
    // ownership. Reported as a path so the fix is obvious.
    expect(findCycles(sources).map(c => [...c.map(rel), rel(c[0])].join(" -> "))).toEqual([]);
  });

  it("the cycle detector actually detects a cycle (self-test)", () => {
    // Proves the fitness test above can fail: a -> b -> c -> a is reported once.
    const graph = new Map<string, string[]>([["a", ["b"]], ["b", ["c"]], ["c", ["a"]], ["d", []]]);
    const cycles = findCyclesIn(graph, ["a", "b", "c", "d"]);
    expect(cycles).toHaveLength(1);
    expect([...cycles[0]].sort()).toEqual(["a", "b", "c"]);
    expect(findCyclesIn(new Map([["a", ["b"]], ["b", []]]), ["a", "b"])).toEqual([]);
  });

  it("feature modules depend on each other only through the reviewed ledger", () => {
    // Feature-to-feature Nest module imports are deliberate wiring, not accidents:
    // a new edge must be added here with a reason. Controllers are never imported.
    const ALLOWED = new Set<string>([
      "incidents/incidents.module.ts -> workflows/workflows.module.ts", // incident create/status hooks dispatch automation
      "auth/auth.module.ts -> mfa/mfa.module.ts", // login challenge and step-up verification
    ]);
    const MODULE_DIRS = ["ai", "analytics", "auth", "domain", "incidents", "mfa", "misc", "ops", "users", "workflows"];
    const featureOf = (r: string) => MODULE_DIRS.find(d => r.startsWith(d + "/"));
    const edges = sources
      .filter(f => f.endsWith(".module.ts"))
      .flatMap(f => [...read(f).matchAll(/from\s+["'](\.[^"']*\.module)["']/g)]
        .map(m => resolveImport(f, m[1]))
        .filter((t): t is string => !!t)
        .map(t => `${rel(f)} -> ${rel(t)}`))
      .filter(e => { const [a, b] = e.split(" -> "); return !!featureOf(a) && !!featureOf(b); });
    expect(edges.filter(e => !ALLOWED.has(e))).toEqual([]);
  });
});
