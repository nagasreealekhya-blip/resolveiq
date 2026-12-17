import { durationMs, unknownCodes } from "./helpers";

describe("durationMs", () => {
  it("parses JWT-style durations", () => {
    expect(durationMs("15m", 0)).toBe(15 * 60000);
    expect(durationMs("900", 0)).toBe(900 * 1000);
    expect(durationMs("1h", 0)).toBe(3600000);
    expect(durationMs("7d", 0)).toBe(7 * 86400000);
    expect(durationMs("250ms", 0)).toBe(250);
  });
  it("falls back on missing or invalid input", () => {
    expect(durationMs(undefined, 42)).toBe(42);
    expect(durationMs("nonsense", 42)).toBe(42);
  });
});

describe("unknownCodes", () => {
  it("returns deduplicated unknown codes", () => {
    expect(unknownCodes(["a", "b", "a", "z"], ["a", "b"])).toEqual(["z"]);
    expect(unknownCodes([], ["a"])).toEqual([]);
  });
});
