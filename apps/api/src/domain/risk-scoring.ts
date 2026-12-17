/** Risk scoring: inherent = likelihood (1-5) x impact (1-5), banded. Pure + unit-tested. */
export function scoreRisk(likelihood: number, impact: number) {
  const l = Math.min(5, Math.max(1, Math.round(+likelihood || 3)));
  const i = Math.min(5, Math.max(1, Math.round(+impact || 3)));
  const score = l * i;
  const riskLevel = score >= 15 ? "CRITICAL" : score >= 10 ? "HIGH" : score >= 5 ? "MEDIUM" : "LOW";
  return { likelihood: l, impactScore: i, score, riskLevel };
}

/** Allowlisted risk fields + server-computed inherent/residual scores (never trusts client scores). */
export function riskData(dto: any, base: any = {}) {
  const d: any = { ...base };
  for (const k of ["title", "description", "category", "likelihood", "impactScore", "residualLikelihood", "residualImpactScore", "mitigationPlan", "contingencyPlan", "ownerId", "status"]) if (dto[k] !== undefined) d[k] = dto[k];
  if (dto.reviewDate !== undefined) d.reviewDate = dto.reviewDate ? new Date(dto.reviewDate) : null;
  if (d.likelihood !== undefined || d.impactScore !== undefined) {
    const s = scoreRisk(d.likelihood ?? base.likelihood ?? 3, d.impactScore ?? base.impactScore ?? 3);
    d.likelihood = s.likelihood; d.impactScore = s.impactScore; d.inherentScore = s.score; d.riskLevel = s.riskLevel;
  }
  if (d.residualLikelihood != null || d.residualImpactScore != null) {
    const s = scoreRisk(d.residualLikelihood ?? 3, d.residualImpactScore ?? 3);
    d.residualLikelihood = s.likelihood; d.residualImpactScore = s.impactScore; d.residualScore = s.score; d.residualRiskLevel = s.riskLevel;
  }
  return d;
}
