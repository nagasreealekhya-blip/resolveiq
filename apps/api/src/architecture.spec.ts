import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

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
    const ALLOWED = new Set([
      "ai/ai.controller.ts",
      "auth/auth.controller.ts",
      "domain/infrastructure.controller.ts",
      "incidents/categories.controller.ts",
      "incidents/priorities.controller.ts",
      "mfa/mfa.controller.ts",
      "misc/audit.controller.ts",
      "misc/problems.controller.ts",
      "ops/service-requests.controller.ts",
      "users/permissions.controller.ts",
    ]);
    const offenders = sources
      .filter(f => f.endsWith(".controller.ts"))
      .filter(f => /this\.db\./.test(read(f)))
      .map(rel)
      .filter(f => !ALLOWED.has(f));
    expect(offenders).toEqual([]);
  });
});
