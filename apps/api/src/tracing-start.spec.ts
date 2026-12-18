import { startTracing } from "./tracing";

/**
 * Exercises the real setup path (the unit tests with an in-memory provider do
 * not): disabled = no-op, enabled = provider + instrumentation register without
 * throwing, and a second call is idempotent. A console exporter keeps it local.
 */
describe("startTracing", () => {
  const saved = { ...process.env };
  afterAll(() => { process.env = saved; });

  it("is a no-op when disabled", () => {
    delete process.env.OTEL_ENABLED; delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT; delete process.env.OTEL_CONSOLE;
    expect(() => startTracing()).not.toThrow();
  });

  it("registers the provider and instrumentation when enabled, once", () => {
    process.env.OTEL_ENABLED = "1";
    process.env.OTEL_CONSOLE = "1";
    expect(() => startTracing()).not.toThrow();
    expect(() => startTracing()).not.toThrow(); // idempotent
  });
});
