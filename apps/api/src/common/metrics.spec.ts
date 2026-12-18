import { MetricsRegistry, metricsAuthorized, labelKey, HTTP_DURATION_BUCKETS } from "./metrics";

describe("MetricsRegistry", () => {
  let r: MetricsRegistry;
  beforeEach(() => { r = new MetricsRegistry(); });

  it("renders counters with sorted, escaped labels", () => {
    r.counter("http_requests_total", "HTTP requests", { method: "GET", route: "/incidents/:id" });
    r.counter("http_requests_total", "HTTP requests", { method: "GET", route: "/incidents/:id" });
    r.counter("http_requests_total", "HTTP requests", { method: "POST", route: "/incidents" });
    const out = r.render();
    expect(out).toContain("# TYPE http_requests_total counter");
    expect(out).toContain('http_requests_total{method="GET",route="/incidents/:id"} 2');
    expect(out).toContain('http_requests_total{method="POST",route="/incidents"} 1');
    expect(r.value("http_requests_total", { method: "GET", route: "/incidents/:id" })).toBe(2);
  });

  it("escapes quotes, backslashes and newlines in label values", () => {
    expect(labelKey({ a: 'x"y\\z\nw' })).toBe('a="x\\"y\\\\z\\nw"');
  });

  it("sets gauges to the latest value", () => {
    r.gauge("resolveiq_database_up", "db", 0);
    r.gauge("resolveiq_database_up", "db", 1);
    expect(r.render()).toContain("resolveiq_database_up 1");
  });

  it("renders histograms as cumulative buckets plus +Inf, sum and count", () => {
    for (const v of [3, 40, 600]) r.observe("http_request_duration_ms", "duration", v, { route: "/x" });
    const out = r.render();
    expect(out).toContain("# TYPE http_request_duration_ms histogram");
    // 3ms lands in every bucket >= 5? no: buckets are 5,10,... so 3 is in all buckets from 5 up (cumulative).
    expect(out).toContain('http_request_duration_ms_bucket{route="/x",le="5"} 1');
    expect(out).toContain('http_request_duration_ms_bucket{route="/x",le="50"} 2');
    expect(out).toContain('http_request_duration_ms_bucket{route="/x",le="1000"} 3');
    expect(out).toContain('http_request_duration_ms_bucket{route="/x",le="+Inf"} 3');
    expect(out).toContain('http_request_duration_ms_sum{route="/x"} 643');
    expect(out).toContain('http_request_duration_ms_count{route="/x"} 3');
  });

  it("keeps series of the same metric separate by label set", () => {
    r.observe("d", "d", 10, { route: "/a" });
    r.observe("d", "d", 20, { route: "/b" });
    const out = r.render();
    expect(out).toContain('d_count{route="/a"} 1');
    expect(out).toContain('d_count{route="/b"} 1');
    expect(out).toContain('d_sum{route="/a"} 10');
  });

  it("uses the documented default HTTP buckets", () => {
    expect(HTTP_DURATION_BUCKETS[0]).toBe(5);
    expect(HTTP_DURATION_BUCKETS.at(-1)).toBe(10000);
  });

  it("reset drops all series", () => {
    r.counter("c", "c");
    r.reset();
    expect(r.render()).toBe("");
  });
});

describe("metricsAuthorized", () => {
  it("requires the configured token (Bearer or query)", () => {
    expect(metricsAuthorized({ authorization: "Bearer s3cret" }, { metricsToken: "s3cret", production: true })).toBe(true);
    expect(metricsAuthorized({ token: "s3cret" }, { metricsToken: "s3cret", production: true })).toBe(true);
    expect(metricsAuthorized({ authorization: "Bearer wrong" }, { metricsToken: "s3cret", production: true })).toBe(false);
    expect(metricsAuthorized({}, { metricsToken: "s3cret", production: true })).toBe(false);
  });
  it("without a token, serves outside production only", () => {
    expect(metricsAuthorized({}, { production: false })).toBe(true);
    expect(metricsAuthorized({}, { production: true })).toBe(false);
  });
});
