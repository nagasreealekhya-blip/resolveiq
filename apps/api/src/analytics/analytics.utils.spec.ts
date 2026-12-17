import { avg, range } from "./analytics.utils";

describe("analytics utils", () => {
  it("avg returns null for an empty list and the mean otherwise", () => {
    expect(avg([])).toBeNull();
    expect(avg([10, 20, 30])).toBe(20);
  });
  it("range defaults to the last 30 days", () => {
    const before = Date.now();
    const { from, to } = range({});
    expect(to.getTime()).toBeGreaterThanOrEqual(before);
    expect(Math.round((to.getTime() - from.getTime()) / 864e5)).toBe(30);
  });
  it("range honors explicit from/to and days", () => {
    const { from, to } = range({ from: "2026-01-01", to: "2026-02-01" });
    expect(from.toISOString().slice(0, 10)).toBe("2026-01-01");
    expect(to.toISOString().slice(0, 10)).toBe("2026-02-01");
    const week = range({ days: "7" });
    expect(Math.round((week.to.getTime() - week.from.getTime()) / 864e5)).toBe(7);
  });
});
