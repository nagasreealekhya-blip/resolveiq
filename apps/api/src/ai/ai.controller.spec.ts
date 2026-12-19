import { AiController } from "./ai.controller";

const u: any = { sub: "u1", roles: ["EMPLOYEE"], permissions: ["ai:use"] };

function setup() {
  const ai: any = {
    assertIncident: jest.fn(async () => {}),
    classify: jest.fn(async () => ({ source: "heuristic" })),
    recommendations: jest.fn(async () => ({ steps: [] })),
    summarizeIncident: jest.fn(async () => ({ summary: "s" })),
    chat: jest.fn(async () => ({ reply: "r" })),
    similar: jest.fn(async () => []),
    route: jest.fn(async () => ({})),
    trends: jest.fn(async () => ({})),
    predictions: jest.fn(async () => ({})),
    feedback: jest.fn(async () => ({})),
    risk: jest.fn(async () => ({})),
  };
  return { c: new AiController(ai), ai };
}

describe("AiController delegation", () => {
  it("checks incident access before classify, recommendations, chat and similar", async () => {
    const { c, ai } = setup();
    await c.classify({ text: "x", incidentId: "i1" } as any, u);
    await c.recs({ text: "x", incidentId: "i1" } as any, u);
    await c.chat({ message: "x", incidentId: "i1" } as any, u);
    await c.similar({ incidentId: "i1" } as any, u);
    expect(ai.assertIncident).toHaveBeenCalledTimes(4);
    expect(ai.assertIncident).toHaveBeenCalledWith(u, "i1");
  });
  it("delegates the DB-backed endpoints to the service", async () => {
    const { c, ai } = setup();
    await c.summarize({ text: "x" } as any, u);
    await c.trends();
    await c.preds({} as any, u);
    await c.feedback("p1", { accept: true } as any, u);
    await c.risk(u);
    expect(ai.summarizeIncident).toHaveBeenCalledWith({ text: "x" }, u);
    expect(ai.trends).toHaveBeenCalled();
    expect(ai.predictions).toHaveBeenCalled();
    expect(ai.feedback).toHaveBeenCalledWith("p1", { accept: true }, u);
    expect(ai.risk).toHaveBeenCalledWith(u);
  });
});
