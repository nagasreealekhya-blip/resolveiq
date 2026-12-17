import { scoreRisk, riskData } from "./risk-scoring";
describe("risk scoring (inherentScore/riskLevel)", () => {
  it("5x5 -> 25 CRITICAL", () => { const s = scoreRisk(5, 5); expect(s).toEqual({ likelihood: 5, impactScore: 5, score: 25, riskLevel: "CRITICAL" }); });
  it("3x4 -> 12 HIGH", () => { expect(scoreRisk(3, 4).riskLevel).toBe("HIGH"); expect(scoreRisk(3, 4).score).toBe(12); });
  it("2x3 -> 6 MEDIUM", () => { expect(scoreRisk(2, 3).riskLevel).toBe("MEDIUM"); });
  it("1x2 -> 2 LOW", () => { expect(scoreRisk(1, 2).riskLevel).toBe("LOW"); });
  it("clamps out-of-range input (0 falls back to default 3)", () => { expect(scoreRisk(99, 0)).toEqual({ likelihood: 5, impactScore: 3, score: 15, riskLevel: "CRITICAL" }); });
  it("defaults invalid input to 3", () => { expect(scoreRisk(NaN as any, undefined as any).score).toBe(9); });
});

describe("riskData (server-computed, allowlisted)", () => {
  it("computes inherent score from client likelihood/impact", () => {
    const d = riskData({ title: "T", likelihood: 4, impactScore: 4 });
    expect(d).toMatchObject({ title: "T", likelihood: 4, impactScore: 4, inherentScore: 16, riskLevel: "CRITICAL" });
  });
  it("computes residual score only when residual inputs are provided", () => {
    expect(riskData({ title: "T" }).residualScore).toBeUndefined();
    const d = riskData({ residualLikelihood: 2, residualImpactScore: 2 });
    expect(d).toMatchObject({ residualLikelihood: 2, residualImpactScore: 2, residualScore: 4, residualRiskLevel: "LOW" });
  });
  it("never trusts client-supplied scores and drops non-allowlisted fields", () => {
    const d = riskData({ title: "T", inherentScore: 999, riskLevel: "CRITICAL", residualScore: 999, id: "hijack", createdAt: "x" });
    expect(d.inherentScore).toBeUndefined();
    expect(d.residualScore).toBeUndefined();
    expect(d.id).toBeUndefined();
    expect(d.createdAt).toBeUndefined();
    expect(d.riskLevel).toBeUndefined();
  });
  it("keeps base values when only one side changes and parses reviewDate", () => {
    const d = riskData({ likelihood: 3 }, { likelihood: 2, impactScore: 5 });
    expect(d).toMatchObject({ likelihood: 3, impactScore: 5, inherentScore: 15, riskLevel: "CRITICAL" });
    expect(riskData({ reviewDate: "2027-01-01" }).reviewDate).toBeInstanceOf(Date);
    expect(riskData({ reviewDate: null }).reviewDate).toBeNull();
  });
});
