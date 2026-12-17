import { scoreRisk } from "./domain.module";
describe("risk scoring (inherentScore/riskLevel)", () => {
  it("5x5 -> 25 CRITICAL", () => { const s = scoreRisk(5, 5); expect(s).toEqual({ likelihood: 5, impactScore: 5, score: 25, riskLevel: "CRITICAL" }); });
  it("3x4 -> 12 HIGH", () => { expect(scoreRisk(3, 4).riskLevel).toBe("HIGH"); expect(scoreRisk(3, 4).score).toBe(12); });
  it("2x3 -> 6 MEDIUM", () => { expect(scoreRisk(2, 3).riskLevel).toBe("MEDIUM"); });
  it("1x2 -> 2 LOW", () => { expect(scoreRisk(1, 2).riskLevel).toBe("LOW"); });
  it("clamps out-of-range input (0 falls back to default 3)", () => { expect(scoreRisk(99, 0)).toEqual({ likelihood: 5, impactScore: 3, score: 15, riskLevel: "CRITICAL" }); });
  it("defaults invalid input to 3", () => { expect(scoreRisk(NaN as any, undefined as any).score).toBe(9); });
});
