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
    await c.feedback("p1", { accept: true } as any, u, {});
    await c.risk(u);
    expect(ai.summarizeIncident).toHaveBeenCalledWith({ text: "x" }, u);
    expect(ai.trends).toHaveBeenCalled();
    expect(ai.predictions).toHaveBeenCalled();
    expect(ai.feedback).toHaveBeenCalledWith("p1", { accept: true }, u, {});
    expect(ai.risk).toHaveBeenCalledWith(u);
  });

  it("falls back from text to description to empty string", async () => {
    const { c, ai } = setup();
    await c.classify({ description: "desc" } as any, u);
    expect(ai.classify).toHaveBeenLastCalledWith("desc", "u1", undefined);
    await c.classify({} as any, u);
    expect(ai.classify).toHaveBeenLastCalledWith("", "u1", undefined);
    await c.recs({ description: "d" } as any, u);
    expect(ai.recommendations).toHaveBeenLastCalledWith("d", "u1", undefined);
    await c.recs({} as any, u);
    expect(ai.recommendations).toHaveBeenLastCalledWith("", "u1", undefined);
    await c.chat({ incidentId: "i1" } as any, u);
    expect(ai.chat).toHaveBeenCalledWith("u1", "", "i1");
    await c.similar({} as any, u);
    expect(ai.similar).toHaveBeenCalledWith("", undefined);
    await c.route({ description: "rd" } as any);
    expect(ai.route).toHaveBeenLastCalledWith("rd");
    await c.route({} as any);
    expect(ai.route).toHaveBeenLastCalledWith("");
  });

  it("health reports a reachable Ollama with the configured URL and model", async () => {
    const prevUrl = process.env.OLLAMA_URL, prevModel = process.env.OLLAMA_MODEL;
    process.env.OLLAMA_URL = "http://ollama.local:11434"; process.env.OLLAMA_MODEL = "m1";
    const fetchSpy = jest.spyOn(globalThis, "fetch" as any).mockResolvedValue({ ok: true } as any);
    try {
      const { c } = setup();
      await expect(c.health()).resolves.toEqual({ ollama: true, model: "m1" });
      expect(fetchSpy).toHaveBeenCalledWith("http://ollama.local:11434/api/tags");
    } finally {
      fetchSpy.mockRestore();
      if (prevUrl === undefined) delete process.env.OLLAMA_URL; else process.env.OLLAMA_URL = prevUrl;
      if (prevModel === undefined) delete process.env.OLLAMA_MODEL; else process.env.OLLAMA_MODEL = prevModel;
    }
  });

  it("health degrades honestly when Ollama is unreachable", async () => {
    const prevModel = process.env.OLLAMA_MODEL;
    delete process.env.OLLAMA_MODEL;
    const fetchSpy = jest.spyOn(globalThis, "fetch" as any).mockRejectedValue(new Error("down"));
    try {
      const { c } = setup();
      await expect(c.health()).resolves.toEqual({ ollama: false, model: "qwen3.5:9b", fallback: "heuristic classifier active" });
    } finally {
      fetchSpy.mockRestore();
      if (prevModel !== undefined) process.env.OLLAMA_MODEL = prevModel;
    }
  });
});
