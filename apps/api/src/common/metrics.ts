/**
 * Minimal Prometheus metrics registry (no external dependency).
 *
 * In-process only: counters, gauges and histograms rendered in the Prometheus
 * text exposition format (version 0.0.4) at GET /api/v1/metrics. This is what
 * a Prometheus scrape needs; it deliberately does not try to be a full client.
 * Label cardinality is the caller's responsibility: HTTP metrics use the
 * Express route TEMPLATE (e.g. /incidents/:id), never the concrete URL.
 */
export const HTTP_DURATION_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

type Labels = Record<string, string | number>;
type Series = { labels: string; count: number; sum: number; bucketCounts?: number[] };
type Metric = { help: string; type: "counter" | "gauge" | "histogram"; buckets?: number[]; series: Map<string, Series> };

/** Prometheus label syntax: values are escaped, keys sorted for a stable output. */
export function labelKey(labels: Labels = {}): string {
  return Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}="${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`)
    .join(",");
}

export class MetricsRegistry {
  private metrics = new Map<string, Metric>();

  private get(name: string, help: string, type: Metric["type"], buckets?: number[]): Metric {
    let m = this.metrics.get(name);
    if (!m) { m = { help, type, buckets, series: new Map() }; this.metrics.set(name, m); }
    return m;
  }
  private series(m: Metric, labels: Labels): Series {
    const key = labelKey(labels);
    let s = m.series.get(key);
    if (!s) { s = { labels: key, count: 0, sum: 0, bucketCounts: m.buckets?.map(() => 0) }; m.series.set(key, s); }
    return s;
  }

  counter(name: string, help: string, labels: Labels = {}, inc = 1): void {
    this.series(this.get(name, help, "counter"), labels).count += inc;
  }
  gauge(name: string, help: string, value: number, labels: Labels = {}): void {
    const s = this.series(this.get(name, help, "gauge"), labels);
    s.count = value;
  }
  observe(name: string, help: string, value: number, labels: Labels = {}, buckets = HTTP_DURATION_BUCKETS): void {
    const m = this.get(name, help, "histogram", buckets);
    const s = this.series(m, labels);
    s.count += 1;
    s.sum += value;
    buckets.forEach((b, i) => { if (value <= b) s.bucketCounts![i] += 1; });
  }

  /** Current value of a counter/gauge series (used by tests and the readiness probe). */
  value(name: string, labels: Labels = {}): number | undefined {
    return this.metrics.get(name)?.series.get(labelKey(labels))?.count;
  }

  render(): string {
    const out: string[] = [];
    for (const [name, m] of [...this.metrics].sort(([a], [b]) => a.localeCompare(b))) {
      out.push(`# HELP ${name} ${m.help}`, `# TYPE ${name} ${m.type}`);
      for (const s of [...m.series.values()].sort((a, b) => a.labels.localeCompare(b.labels))) {
        const lbl = s.labels ? `{${s.labels}}` : "";
        if (m.type !== "histogram") { out.push(`${name}${lbl} ${s.count}`); continue; }
        const withLe = (le: string) => `{${s.labels ? s.labels + "," : ""}le="${le}"}`;
        m.buckets!.forEach((b, i) => out.push(`${name}_bucket${withLe(String(b))} ${s.bucketCounts![i]}`));
        out.push(`${name}_bucket${withLe("+Inf")} ${s.count}`);
        out.push(`${name}_sum${lbl} ${s.sum}`, `${name}_count${lbl} ${s.count}`);
      }
    }
    return out.join("\n") + (out.length ? "\n" : "");
  }

  /** Test-only: drop all series. */
  reset(): void { this.metrics.clear(); }
}

export const metrics = new MetricsRegistry();

/**
 * Access rule for the /metrics scrape endpoint.
 * - With METRICS_TOKEN set, the caller must present it (Bearer header or ?token=).
 * - Without a token, metrics are served only outside production (404 in prod).
 */
export function metricsAuthorized(
  provided: { authorization?: string; token?: string },
  env: { metricsToken?: string; production?: boolean },
): boolean {
  const token = (provided.authorization || "").replace(/^Bearer\s+/i, "") || provided.token;
  if (env.metricsToken) return token === env.metricsToken;
  return !env.production;
}
