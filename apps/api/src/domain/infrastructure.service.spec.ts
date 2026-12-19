import { InfrastructureService } from "./infrastructure.service";

function setup(over: any = {}) {
  const db: any = {
    $queryRaw: jest.fn(async () => [{ "?column?": 1 }]),
    user: { count: jest.fn(async () => 4) },
    incident: { count: jest.fn(async () => 3) },
    asset: { count: jest.fn(async () => 2) },
    risk: { count: jest.fn(async () => 1) },
    ...over,
  };
  return { s: new InfrastructureService(db), db };
}

describe("InfrastructureService", () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  it("reports database/ollama up and the model list when both answer", async () => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ models: [{ name: "qwen:latest" }] }) })) as any;
    const { s } = setup();
    const out: any = await s.status();
    expect(out.database).toBe("up");
    expect(out.ollama).toBe("up");
    expect(out.ollamaModels).toBe("qwen:latest");
    expect(out.aiFallback).toBe("provider-optional");
    expect(out.counts).toMatchObject({ users: 4, openIncidents: 3, assets: 2, openHighRisks: 1 });
  });

  it("degrades to down + heuristic fallback when the DB and Ollama fail", async () => {
    global.fetch = jest.fn(async () => { throw new Error("refused"); }) as any;
    const { s } = setup({ $queryRaw: jest.fn(async () => { throw new Error("db down"); }) });
    const out: any = await s.status();
    expect(out.database).toBe("down");
    expect(out.ollama).toBe("down");
    expect(out.ollamaModels).toBeNull();
    expect(out.aiFallback).toBe("heuristic-fallback-active");
  });
});
