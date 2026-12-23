import { scoreRisk, riskData } from "./risk-scoring";

/**
 * Mutation-driven spec for the server-computed risk rules: every branch, clamp,
 * rounding step and allowlist entry is pinned to an exact expected value, so a
 * surviving mutant in Stryker is a real coverage gap rather than a missing assert.
 */
describe("scoreRisk", () => {
  it("multiplies likelihood by impact and bands the score at every boundary", () => {
    // Boundaries: >= 5 MEDIUM, >= 10 HIGH, >= 15 CRITICAL (one below each first).
    expect(scoreRisk(1, 1)).toEqual({ likelihood: 1, impactScore: 1, score: 1, riskLevel: "LOW" });
    expect(scoreRisk(2, 2)).toEqual({ likelihood: 2, impactScore: 2, score: 4, riskLevel: "LOW" });
    expect(scoreRisk(1, 5)).toEqual({ likelihood: 1, impactScore: 5, score: 5, riskLevel: "MEDIUM" });
    expect(scoreRisk(3, 3)).toEqual({ likelihood: 3, impactScore: 3, score: 9, riskLevel: "MEDIUM" });
    expect(scoreRisk(2, 5)).toEqual({ likelihood: 2, impactScore: 5, score: 10, riskLevel: "HIGH" });
    expect(scoreRisk(3, 4)).toEqual({ likelihood: 3, impactScore: 4, score: 12, riskLevel: "HIGH" });
    expect(scoreRisk(3, 5)).toEqual({ likelihood: 3, impactScore: 5, score: 15, riskLevel: "CRITICAL" });
    expect(scoreRisk(5, 5)).toEqual({ likelihood: 5, impactScore: 5, score: 25, riskLevel: "CRITICAL" });
  });
  it("clamps both dimensions into 1..5", () => {
    expect(scoreRisk(-3, -3)).toEqual({ likelihood: 1, impactScore: 1, score: 1, riskLevel: "LOW" });
    expect(scoreRisk(99, 6)).toEqual({ likelihood: 5, impactScore: 5, score: 25, riskLevel: "CRITICAL" });
    expect(scoreRisk(-1, 9).likelihood).toBe(1);
    expect(scoreRisk(-1, 9).impactScore).toBe(5);
  });
  it("rounds to the nearest whole level", () => {
    expect(scoreRisk(2.4, 4.4).likelihood).toBe(2);
    expect(scoreRisk(2.5, 4.5).likelihood).toBe(3);
    expect(scoreRisk(2.5, 4.5).impactScore).toBe(5);
  });
  it("defaults non-numeric input to 3 instead of producing NaN", () => {
    expect(scoreRisk("abc" as any, undefined as any)).toEqual({ likelihood: 3, impactScore: 3, score: 9, riskLevel: "MEDIUM" });
    // Documented quirk: 0 is falsy in the `+value || 3` fallback, so it defaults like NaN rather than clamping to 1.
    expect(scoreRisk(0, 0)).toEqual({ likelihood: 3, impactScore: 3, score: 9, riskLevel: "MEDIUM" });
  });
});

describe("riskData", () => {
  const base = { id: "r1", title: "old", likelihood: 3, impactScore: 3, inherentScore: 9, riskLevel: "MEDIUM", version: 4 };

  it("keeps allowlisted fields and drops everything else (client scores included)", () => {
    const d = riskData({ title: "new", status: "OPEN", ownerId: "u1", inherentScore: 25, riskLevel: "CRITICAL", residualScore: 25, hacked: true, id: "evil", version: 99 }, base);
    expect(d.title).toBe("new");
    expect(d.status).toBe("OPEN");
    expect(d.ownerId).toBe("u1");
    expect(d.hacked).toBeUndefined();
    expect(d.id).toBe("r1"); // base wins for non-allowlisted fields
    expect(d.version).toBe(4);
  });

  it("recomputes inherent score from the merged dimensions, never from client input", () => {
    const d = riskData({ likelihood: 5, inherentScore: 1, riskLevel: "LOW" }, base);
    expect(d.likelihood).toBe(5);
    expect(d.impactScore).toBe(3);
    expect(d.inherentScore).toBe(15);
    expect(d.riskLevel).toBe("CRITICAL");
  });

  it("recomputes from the stored base when only one dimension changes", () => {
    const d = riskData({ impactScore: 5 }, { ...base, likelihood: 2 });
    expect(d.inherentScore).toBe(10);
    expect(d.riskLevel).toBe("HIGH");
  });

  it("computes residual scores when only residualLikelihood is supplied", () => {
    const d = riskData({ residualLikelihood: 5 }, base);
    expect(d.residualLikelihood).toBe(5);
    expect(d.residualImpactScore).toBe(3);
    expect(d.residualScore).toBe(15);
    expect(d.residualRiskLevel).toBe("CRITICAL");
  });

  it("computes residual scores when only residualImpactScore is supplied", () => {
    const d = riskData({ residualImpactScore: 4 }, { ...base, residualLikelihood: 2 });
    expect(d.residualLikelihood).toBe(2);
    expect(d.residualImpactScore).toBe(4);
    expect(d.residualScore).toBe(8);
    expect(d.residualRiskLevel).toBe("MEDIUM");
  });

  it("leaves residual fields untouched when neither residual dimension is supplied", () => {
    const d = riskData({ title: "t" }, { ...base, residualLikelihood: 4, residualImpactScore: 2, residualScore: 8 });
    expect(d.residualLikelihood).toBe(4);
    expect(d.residualScore).toBe(8);
  });

  it("parses reviewDate and clears it with null", () => {
    expect(riskData({ reviewDate: "2030-01-02T03:04:05.000Z" }, base).reviewDate).toBeInstanceOf(Date);
    expect(riskData({ reviewDate: "2030-01-02T03:04:05.000Z" }, base).reviewDate.toISOString()).toBe("2030-01-02T03:04:05.000Z");
    expect(riskData({ reviewDate: null }, base).reviewDate).toBeNull();
  });

  it("does not touch scores when no scoring field is supplied", () => {
    const d = riskData({ description: "x" }, base);
    expect(d.inherentScore).toBe(9);
    expect(d.riskLevel).toBe("MEDIUM");
    expect(d.residualScore).toBeUndefined();
  });
});
