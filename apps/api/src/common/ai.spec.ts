import { heuristicClassify, ClassificationSchema } from "./ai.service";
describe("AI heuristic fallback + schema",()=>{
  it("classifies VPN as Network HIGH",()=>{ const r=heuristicClassify("VPN disconnects from network every 5 minutes"); expect(r.category).toBe("Network"); expect(ClassificationSchema.safeParse(r).success).toBe(true); expect(r.confidence).toBeGreaterThan(0); });
  it("classifies password as Access",()=>{ expect(heuristicClassify("user password login locked out").category).toBe("Access"); });
  it("outage is CRITICAL",()=>{ expect(heuristicClassify("server down outage all users cannot work").priority).toBe("CRITICAL"); });
  it("schema rejects bad priority",()=>{ expect(ClassificationSchema.safeParse({category:"x",priority:"URGENT",urgency:"LOW",impact:"LOW",confidence:2,explanation:"e"}).success).toBe(false); });
});
