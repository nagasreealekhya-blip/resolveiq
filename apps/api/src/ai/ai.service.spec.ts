import { AiService, heuristicClassify, ClassificationSchema } from "./ai.service";
describe("AI heuristic fallback + schema",()=>{
  it("classifies VPN as Network HIGH",()=>{ const r=heuristicClassify("VPN disconnects from network every 5 minutes"); expect(r.category).toBe("Network"); expect(ClassificationSchema.safeParse(r).success).toBe(true); expect(r.confidence).toBeGreaterThan(0); });
  it("classifies password as Access",()=>{ expect(heuristicClassify("user password login locked out").category).toBe("Access"); });
  it("outage is CRITICAL",()=>{ expect(heuristicClassify("server down outage all users cannot work").priority).toBe("CRITICAL"); });
  it("schema rejects bad priority",()=>{ expect(ClassificationSchema.safeParse({category:"x",priority:"URGENT",urgency:"LOW",impact:"LOW",confidence:2,explanation:"e"}).success).toBe(false); });
  it("schema rejects a category outside the supported set",()=>{ expect(ClassificationSchema.safeParse({category:"Database",priority:"HIGH",urgency:"LOW",impact:"LOW",confidence:0.5,explanation:"e"}).success).toBe(false); expect(ClassificationSchema.safeParse({category:"Network",priority:"HIGH",urgency:"LOW",impact:"LOW",confidence:0.5,explanation:"e"}).success).toBe(true); });
});

function setup(over: any = {}) {
  const db: any = {
    aIPrediction: { create: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })) },
    aIRecommendation: { create: jest.fn(async ({ data }: any) => ({ id: "rec", ...data })) },
    aIConversation: { create: jest.fn(async ({ data }: any) => ({ id: "c", ...data })) },
    knowledgeArticle: { findMany: jest.fn(async () => []) },
    incident: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    ...over,
  };
  return { svc: new AiService(db), db };
}
const ollamaJson = (obj: any) => ({ ok: true, json: async () => ({ message: { content: JSON.stringify(obj) } }) });
const valid = { category: "Network", priority: "HIGH", urgency: "HIGH", impact: "HIGH", confidence: 0.8, explanation: "vpn" };

describe("AiService.classify (Ollama with graceful fallback)", () => {
  const origFetch = global.fetch;
  afterEach(() => { global.fetch = origFetch; });
  it("uses Ollama when it returns valid JSON and normalizes enum casing", async () => {
    global.fetch = jest.fn(async () => ollamaJson({ ...valid, priority: "high" })) as any;
    const { svc, db } = setup();
    const out: any = await svc.classify("vpn down", "u1", "i1");
    expect(out.provider).toMatch(/^ollama:/);
    expect(out.source).toBe("ollama");
    expect(out.aiGenerated).toBe(true);
    expect(out.suggestion.priority).toBe("HIGH");
    expect(db.aIPrediction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ incidentId: "i1", type: "CLASSIFY" }) }));
  });
  it("falls back to the heuristic when the model output violates the schema", async () => {
    global.fetch = jest.fn(async () => ollamaJson({ ...valid, priority: "URGENT" })) as any;
    const { svc } = setup();
    const out: any = await svc.classify("vpn down", "u1");
    expect(out.provider).toBe("heuristic-fallback");
    expect(out.source).toBe("heuristic");
    expect(out.aiGenerated).toBe(false);
    expect(out.suggestion.category).toBe("Network");
  });
  it("falls back when the provider is unreachable", async () => {
    global.fetch = jest.fn(async () => { throw new Error("ECONNREFUSED"); }) as any;
    const { svc } = setup();
    const out: any = await svc.classify("printer broken", "u1");
    expect(out.provider).toBe("heuristic-fallback");
    expect(ClassificationSchema.safeParse(out.suggestion).success).toBe(true);
  });
});

describe("AiService domain helpers", () => {
  it("summarize keeps the first three sentences and handles empty input", () => {
    const { svc } = setup();
    expect(svc.summarize("One. Two. Three. Four.").summary).toBe("One. Two. Three.");
    expect(svc.summarize("").summary).toBe("");
    expect(svc.summarize("One. Two.").source).toBe("extractive");
    expect(svc.summarize("One. Two.").aiGenerated).toBe(false);
  });
  it("recommendations persists steps only for a real incident and returns KB matches", async () => {
    const kb = [{ id: "kb1", title: "VPN troubleshooting" }];
    const { svc, db } = setup({ knowledgeArticle: { findMany: jest.fn(async () => kb) } });
    const out: any = await svc.recommendations("VPN disconnects often", "u1", "i1");
    expect(out.knowledgeArticles).toEqual(kb);
    expect(out.source).toBe("rule-based");
    expect(out.aiGenerated).toBe(false);
    expect(db.aIRecommendation.create).toHaveBeenCalledTimes(out.steps.length);
    const { svc: svc2, db: db2 } = setup();
    await svc2.recommendations("VPN disconnects often", "u1");
    expect(db2.aIRecommendation.create).not.toHaveBeenCalled();
  });
  it("similar scores overlapping words, filters weak matches, and excludes the current incident", async () => {
    const rows = [
      { id: "i1", title: "VPN drops", description: "network disconnect", status: "OPEN", priority: "HIGH" },
      { id: "i2", title: "Printer jam", description: "paper", status: "OPEN", priority: "LOW" },
      { id: "i3", title: "VPN gateway", description: "network outage", status: "CLOSED", priority: "HIGH" },
    ];
    // Mirror the real query: the excluded incident never comes back from the database.
    const { svc, db } = setup({ incident: { findMany: jest.fn(async ({ where }: any) => rows.filter(r => r.id !== where?.id?.not)) } });
    const out: any = await svc.similar("VPN network disconnect", "i1");
    expect(out.map((x: any) => x.id)).toEqual(["i3"]);
    expect(db.incident.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: "i1" } }) }));
  });
  it("route maps the category to a matching team and the least-loaded agent", async () => {
    const { svc } = setup({
      user: { findMany: jest.fn(async () => [
        { id: "a1", firstName: "A", lastName: "One", _count: { assignedIncidents: 4 } },
        { id: "a2", firstName: "B", lastName: "Two", _count: { assignedIncidents: 1 } },
      ]) },
      team: { findMany: jest.fn(async () => [{ id: "t1", name: "Network Operations" }, { id: "t2", name: "Other" }]) },
    });
    const out: any = await svc.route("vpn network down");
    expect(out.suggestedTeam).toEqual({ id: "t1", name: "Network Operations" });
    expect(out.suggestedAgent).toEqual({ id: "a2", name: "B Two", openAssigned: 1 });
  });
  it("route is honest when no team matches the category", async () => {
    const { svc } = setup({ team: { findMany: jest.fn(async () => [{ id: "t2", name: "Desk" }]) } });
    const out: any = await svc.route("vpn network down");
    expect(out.suggestedTeam).toBeNull();
    expect(out.reason).toMatch(/No team name matches/);
  });
  it("chat unwraps a JSON envelope from the provider and stores both turns", async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn(async () => ollamaJson({ reply: "Restart the VPN client." })) as any;
    try {
      const { svc, db } = setup();
      const out: any = await svc.chat("u1", "vpn broken", "i1");
      expect(out.reply).toBe("Restart the VPN client.");
      expect(db.aIConversation.create).toHaveBeenCalledTimes(2);
    } finally { global.fetch = origFetch; }
  });
  it("chat falls back to heuristic steps when the provider is offline", async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn(async () => { throw new Error("offline"); }) as any;
    try {
      const { svc } = setup();
      const out: any = await svc.chat("u1", "password login problem");
      expect(out.reply).toMatch(/offline fallback/);
    } finally { global.fetch = origFetch; }
  });
});
