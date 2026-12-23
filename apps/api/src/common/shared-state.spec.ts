import { MemoryState, RedisState } from "./shared-state";
import { metrics } from "./metrics";

/**
 * Redis outage and recovery: RedisState must never fail a request. During an
 * outage it degrades to in-process memory; when Redis returns it uses Redis
 * again (state written during the outage stays process-local by design).
 */
function fakeRedis() {
  let up = true;
  const map = new Map<string, string>();
  const guard = () => { if (!up) throw new Error("ECONNREFUSED"); };
  const client: any = {
    get: async (k: string) => { guard(); return map.get(k) ?? null; },
    set: async (k: string, v: string) => { guard(); map.set(k, v); return "OK"; },
    incr: async (k: string) => { guard(); const n = Number(map.get(k) || 0) + 1; map.set(k, String(n)); return n; },
    pexpire: async () => { guard(); return 1; },
    del: async (k: string) => { guard(); return map.delete(k) ? 1 : 0; },
  };
  return { client, down: () => { up = false; }, recover: () => { up = true; }, map };
}

describe("RedisState outage and recovery", () => {
  it("uses Redis while it is healthy", async () => {
    const r = fakeRedis();
    const s = new RedisState(r.client);
    expect(s.kind).toBe("redis");
    await s.set("k", "v", 1000);
    expect(await s.get("k")).toBe("v");
    expect(r.map.get("k")).toBe("v");
    expect(await s.incr("n", 1000)).toBe(1);
  });

  it("degrades to memory during an outage without throwing", async () => {
    const r = fakeRedis();
    const s = new RedisState(r.client);
    r.down();
    await expect(s.set("k", "during-outage", 1000)).resolves.toBeUndefined();
    expect(await s.get("k")).toBe("during-outage");
    expect(await s.incr("n", 1000)).toBe(1);
    await expect(s.del("k")).resolves.toBeUndefined();
  });

  it("uses Redis again after recovery; outage-era keys remain process-local", async () => {
    const r = fakeRedis();
    const s = new RedisState(r.client);
    r.down();
    await s.set("k", "outage", 1000);
    await s.incr("n", 1000); // fallback counter = 1
    r.recover();
    await s.set("k2", "redis", 1000);
    expect(await s.get("k2")).toBe("redis");
    expect(r.map.get("k2")).toBe("redis");
    // The outage-era key is not in Redis; reads now go to Redis (documented trade-off).
    expect(await s.get("k")).toBeNull();
    expect(await s.incr("n", 1000)).toBe(1); // Redis counter starts fresh
  });

  it("exports resolveiq_redis_up while healthy, during an outage and after recovery", async () => {
    const r = fakeRedis();
    const s = new RedisState(r.client);
    await s.set("k", "v", 1000);
    expect(metrics.value("resolveiq_redis_up")).toBe(1);
    expect(metrics.render()).toContain("resolveiq_redis_up 1");
    r.down();
    await s.get("k");
    expect(metrics.value("resolveiq_redis_up")).toBe(0);
    r.recover();
    await s.set("k2", "v2", 1000);
    expect(metrics.value("resolveiq_redis_up")).toBe(1);
  });

  it("MemoryState expires entries and caps its size", async () => {
    let now = 0; const m = new MemoryState(() => now, 2);
    await m.set("a", "1", 10); await m.set("b", "2", 10); await m.set("c", "3", 10);
    expect(m.size).toBe(2); // oldest pruned
    now = 20;
    expect(await m.get("b")).toBeNull(); // expired
  });
});
