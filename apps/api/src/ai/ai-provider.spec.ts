import { llmChat, llmModelName, llmProvider, openAiCompatibleChat } from "./ai.service";

/**
 * The OpenAI-compatible provider is an alternative transport, never an alternative
 * safety path: the same timeout, Zod validation and heuristic fallback apply. These
 * tests pin the transport contract only (the service-level fallback is covered in
 * ai.service.spec.ts / ai.service.flows.spec.ts).
 */
const KEYS = ["LLM_PROVIDER", "LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL", "OLLAMA_URL", "OLLAMA_MODEL", "AI_TIMEOUT_MS"] as const;
const saved: Record<string, string | undefined> = {};
const fetchMock = jest.fn();

beforeEach(() => {
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  fetchMock.mockReset();
  global.fetch = fetchMock as any;
});
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

const jsonResponse = (body: any, ok = true) => ({ ok, json: async () => body });

describe("llmProvider", () => {
  it("defaults to ollama and switches only on the exact opt-in value", () => {
    expect(llmProvider()).toBe("ollama");
    process.env.LLM_PROVIDER = "openai-compatible";
    expect(llmProvider()).toBe("openai-compatible");
    process.env.LLM_PROVIDER = "OpenAI";
    expect(llmProvider()).toBe("ollama");
  });
  it("reports the model of the active provider", () => {
    process.env.OLLAMA_MODEL = "qwen2.5:3b";
    expect(llmModelName()).toBe("qwen2.5:3b");
    process.env.LLM_PROVIDER = "openai-compatible";
    process.env.LLM_MODEL = "gpt-fast";
    expect(llmModelName()).toBe("gpt-fast");
  });
  it("routes llmChat to the configured provider", async () => {
    process.env.OLLAMA_URL = "http://ollama.test";
    fetchMock.mockResolvedValue(jsonResponse({ message: { content: "{}" } }));
    await llmChat("hello");
    expect(fetchMock.mock.calls[0][0]).toBe("http://ollama.test/api/chat");

    fetchMock.mockClear();
    process.env.LLM_PROVIDER = "openai-compatible";
    process.env.LLM_BASE_URL = "http://llm.test/v1/";
    process.env.LLM_MODEL = "m";
    await llmChat("hello");
    expect(fetchMock.mock.calls[0][0]).toBe("http://llm.test/v1/chat/completions");
  });
});

describe("openAiCompatibleChat", () => {
  it("returns null without calling the network when base URL or model is missing", async () => {
    expect(await openAiCompatibleChat("x")).toBeNull();
    process.env.LLM_BASE_URL = "http://llm.test/v1";
    expect(await openAiCompatibleChat("x")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts the model and messages with a bearer key, and returns the content", async () => {
    process.env.LLM_BASE_URL = "http://llm.test/v1";
    process.env.LLM_MODEL = "gpt-fast";
    process.env.LLM_API_KEY = "secret-key";
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: "{\"category\":\"Network\"}" } }] }));
    const out = await openAiCompatibleChat("VPN down");
    expect(out).toBe("{\"category\":\"Network\"}");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://llm.test/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer secret-key");
    const body = JSON.parse(init.body);
    expect(body.model).toBe("gpt-fast");
    expect(body.stream).toBe(false);
    expect(body.messages.at(-1).content).toBe("VPN down");
  });

  it("omits the Authorization header when no key is configured", async () => {
    process.env.LLM_BASE_URL = "http://llm.test/v1";
    process.env.LLM_MODEL = "m";
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: "ok" } }] }));
    await openAiCompatibleChat("x");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it("returns null on a non-2xx response, a malformed body or a missing content field", async () => {
    process.env.LLM_BASE_URL = "http://llm.test/v1";
    process.env.LLM_MODEL = "m";
    fetchMock.mockResolvedValueOnce(jsonResponse({}, false));
    expect(await openAiCompatibleChat("x")).toBeNull();
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => { throw new Error("bad json"); } });
    expect(await openAiCompatibleChat("x")).toBeNull();
    fetchMock.mockResolvedValueOnce(jsonResponse({ choices: [] }));
    expect(await openAiCompatibleChat("x")).toBeNull();
  });

  it("aborts at AI_TIMEOUT_MS instead of hanging", async () => {
    process.env.LLM_BASE_URL = "http://llm.test/v1";
    process.env.LLM_MODEL = "m";
    process.env.AI_TIMEOUT_MS = "50";
    fetchMock.mockImplementation((_url: string, init: any) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const start = Date.now();
    expect(await openAiCompatibleChat("x")).toBeNull();
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
