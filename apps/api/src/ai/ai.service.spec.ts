import { AiService, heuristicClassify, ClassificationSchema, parseClassification, classifyPrompt } from "./ai.service";
describe("AI heuristic fallback + schema",()=>{
  it("classifies VPN as Network HIGH",()=>{ const r=heuristicClassify("VPN disconnects from network every 5 minutes"); expect(r.category).toBe("Network"); expect(ClassificationSchema.safeParse(r).success).toBe(true); expect(r.confidence).toBeGreaterThan(0); });
  it("classifies password as Access",()=>{ expect(heuristicClassify("user password login locked out").category).toBe("Access"); });
  it("outage is CRITICAL",()=>{ expect(heuristicClassify("server down outage all users cannot work").priority).toBe("CRITICAL"); });
  it("schema rejects bad priority",()=>{ expect(ClassificationSchema.safeParse({category:"x",priority:"URGENT",urgency:"LOW",impact:"LOW",confidence:2,explanation:"e"}).success).toBe(false); });
  it("schema rejects a category outside the supported set",()=>{ expect(ClassificationSchema.safeParse({category:"Database",priority:"HIGH",urgency:"LOW",impact:"LOW",confidence:0.5,explanation:"e"}).success).toBe(false); expect(ClassificationSchema.safeParse({category:"Network",priority:"HIGH",urgency:"LOW",impact:"LOW",confidence:0.5,explanation:"e"}).success).toBe(true); });
  // Severity adjustments: blast radius and failure risk, not just keywords.
  it("keeps a single-user degraded symptom at MEDIUM",()=>{ expect(heuristicClassify("Wi-Fi drops whenever the laptop is undocked").priority).toBe("MEDIUM"); });
  it("raises hardware/data-loss failure wording to at least HIGH",()=>{ expect(heuristicClassify("Hard drive making clicking noises").priority).toBe("HIGH"); });
  it("does not downgrade a multi-user symptom",()=>{ expect(heuristicClassify("VPN disconnects for the entire team").priority).toBe("HIGH"); });
  it("keeps a rejected mailbox with an exceeded quota at HIGH, not CRITICAL",()=>{ expect(heuristicClassify("Mailbox quota exceeded and mail is rejected").priority).toBe("HIGH"); });
  it("never downgrades a CRITICAL event",()=>{ expect(heuristicClassify("malware detected on the server for all users").priority).toBe("CRITICAL"); });
  it("confirmed active-threat wording is CRITICAL (exfiltration in progress, C2 contact, zero-day, insider, compromise)",()=>{
    expect(heuristicClassify("Insider threat data exfiltration in progress").priority).toBe("CRITICAL");
    expect(heuristicClassify("Botnet command and control server contacted").priority).toBe("CRITICAL");
    expect(heuristicClassify("Zero-day exploit actively being exploited").priority).toBe("CRITICAL");
    expect(heuristicClassify("Privileged account password compromised and shared").priority).toBe("CRITICAL");
    expect(heuristicClassify("Healthcare patient records accessed without authorization").priority).toBe("CRITICAL");
  });
  it("enterprise-scale wording is CRITICAL (all-transactions failing, enterprise-wide, internet unreachable, system down)",()=>{
    expect(heuristicClassify("Payment gateway down all transactions failing").priority).toBe("CRITICAL");
    expect(heuristicClassify("Firewall blocking all outbound traffic enterprise-wide").priority).toBe("CRITICAL");
    expect(heuristicClassify("Core router BGP session down internet unreachable").priority).toBe("CRITICAL");
    expect(heuristicClassify("ERP system down month-end close blocked").priority).toBe("CRITICAL");
  });
  it("data loss prevention (the DLP product name) is not a data-loss event",()=>{
    // "data loss prevention" must not trip the CRITICAL "data loss" token; FAILURE_RISK still floors it at HIGH.
    expect(heuristicClassify("Data loss prevention blocked a large upload").priority).toBe("HIGH");
    // genuine data-loss wording stays CRITICAL.
    expect(heuristicClassify("customer database data loss confirmed after the migration").priority).toBe("CRITICAL");
  });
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
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new AiService(db, audit), db, audit };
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
  it("aborts a hanging provider after AI_TIMEOUT_MS and falls back", async () => {
    const prev = process.env.AI_TIMEOUT_MS;
    process.env.AI_TIMEOUT_MS = "20";
    global.fetch = jest.fn((_url: any, opts: any) => new Promise((_res, rej) => { opts.signal.addEventListener("abort", () => rej(new Error("aborted"))); })) as any;
    try {
      const { svc } = setup();
      const out: any = await svc.classify("vpn down", "u1");
      expect(out.provider).toBe("heuristic-fallback");
      expect(out.source).toBe("heuristic");
    } finally {
      if (prev === undefined) delete process.env.AI_TIMEOUT_MS; else process.env.AI_TIMEOUT_MS = prev;
    }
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
    const kb = [{ id: "kb1", title: "VPN troubleshooting", body: "reconnect the client" }];
    const findMany: any = jest.fn(async () => kb);
    const { svc, db } = setup({ knowledgeArticle: { findMany } });
    const out: any = await svc.recommendations("VPN disconnects often", "u1", "i1");
    expect(out.knowledgeArticles[0]).toMatchObject({ id: "kb1", matchedTerms: ["vpn"] });
    expect(out.groundedInKnowledgeBase).toBe(true);
    // Drafts can never be grounding sources: the query is restricted to PUBLISHED.
    expect(findMany.mock.calls[0][0].where.status).toBe("PUBLISHED");
    expect(out.source).toBe("rule-based");
    expect(out.aiGenerated).toBe(false);
    expect(out.disclaimer).toMatch(/No privileged operations are executed automatically/);
    expect(db.aIRecommendation.create).toHaveBeenCalledTimes(out.steps.length);
    const { svc: svc2, db: db2 } = setup();
    await svc2.recommendations("VPN disconnects often", "u1");
    expect(db2.aIRecommendation.create).not.toHaveBeenCalled();
  });
  it("ranks KB articles by matched terms and reports no grounding when nothing matches", async () => {
    const rows = [
      { id: "kb1", title: "Printer queue", body: "clear the spooler" },
      { id: "kb2", title: "VPN reconnect guide", body: "reset the VPN adapter and reconnect" },
    ];
    const { svc } = setup({ knowledgeArticle: { findMany: jest.fn(async () => rows) } });
    const out: any = await svc.recommendations("VPN adapter keeps dropping the connection", "u1");
    expect(out.knowledgeArticles.map((a: any) => a.id)).toEqual(["kb2"]);
    expect(out.knowledgeArticles[0].matchedTerms).toEqual(expect.arrayContaining(["vpn", "adapter"]));

    const findMany = jest.fn(async () => []);
    const { svc: svc2 } = setup({ knowledgeArticle: { findMany } });
    const none: any = await svc2.recommendations("the and for with", "u1");
    expect(findMany).not.toHaveBeenCalled();
    expect(none.groundedInKnowledgeBase).toBe(false);
    expect(none.knowledgeArticles).toEqual([]);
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
    expect(out.data.map((x: any) => x.id)).toEqual(["i3"]);
    expect(db.incident.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: "i1" } }) }));
    // Empty result: meta must stay numeric (limit 0 made totalPages NaN -> null in JSON).
    const empty: any = await svc.similar("zzz qqq", "i1");
    expect(empty.data).toEqual([]);
    expect(empty.meta).toEqual({ total: 0, page: 1, limit: 1, totalPages: 0 });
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

describe("explainability and provider-output parsing", () => {
  it("the heuristic explanation names the matched signals and stays schema-valid", () => {
    const r = heuristicClassify("VPN gateway down for all users");
    expect(r.explanation).toMatch(/Matched Network signals/);
    expect(r.explanation).toMatch(/vpn/);
    expect(r.explanation).toMatch(/severity/);
    expect(r.explanation).toMatch(/not a model output/);
    expect(r.confidence).toBeGreaterThan(0);
    expect(ClassificationSchema.safeParse(r).success).toBe(true);
  });

  it("parseClassification normalizes enum casing and rejects malformed output", () => {
    const ok = parseClassification(JSON.stringify({ ...valid, priority: "medium", urgency: "Low" }));
    expect(ok).toMatchObject({ priority: "MEDIUM", urgency: "LOW" });
    expect(parseClassification(null)).toBeNull();
    expect(parseClassification("not json")).toBeNull();
    expect(parseClassification(JSON.stringify({ ...valid, category: "Database" }))).toBeNull();
    expect(parseClassification(JSON.stringify({ ...valid, confidence: 2 }))).toBeNull();
  });

  it("classifyPrompt caps the incident text sent to the provider", () => {
    const p = classifyPrompt("x".repeat(5000));
    expect(p.length).toBeLessThan(2200);
    expect(p.startsWith("Classify this IT incident.")).toBe(true);
  });
});

describe("AiService.evaluation", () => {
  it("returns overall, dev and held-out test reports from the same engine as ai:eval", () => {
    const { svc } = setup();
    const e: any = svc.evaluation();
    expect(e.dataset.cases).toBeGreaterThan(300);
    expect(e.dataset.dev + e.dataset.test).toBe(e.dataset.cases);
    expect(e.overall.n).toBe(e.dataset.cases);
    expect(e.test.n).toBe(e.dataset.test);
    expect(e.dev.n).toBe(e.dataset.dev);
    expect(e.overall.category.accuracy).toBeGreaterThan(0.6);
    expect(e.method).toMatch(/heuristic/);
  });
});
