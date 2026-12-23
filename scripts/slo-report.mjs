// Generate a deterministic SLO report from either:
//   --input <fixture.json>   offline normalized snapshot (no network)
//   --prometheus <url>       live Prometheus instant queries (or PROMETHEUS_URL)
// Optional: --window <duration> (default 30d), --out <file>.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  buildPrometheusQueries, buildSloReport, extractPrometheusValue, renderSloReport, SLO_TARGETS,
} from "./lib/slo-report.mjs";

function argValue(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function usage(message) {
  if (message) console.error(message);
  console.error("Usage: node scripts/slo-report.mjs --input <fixture.json> | --prometheus <url> [--window 30d] [--out <file>]");
  process.exit(2);
}

function setPath(target, dotted, value) {
  const parts = dotted.split(".");
  let node = target;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!node[parts[i]] || typeof node[parts[i]] !== "object") node[parts[i]] = {};
    node = node[parts[i]];
  }
  node[parts[parts.length - 1]] = value;
}

async function collectLive(baseUrl, window) {
  const root = baseUrl.replace(/\/+$/, "");
  const input = { window, note: `Live Prometheus query against ${root}`, totals: {}, burnRates: {} };
  for (const { field, query } of buildPrometheusQueries(window)) {
    const url = `${root}/api/v1/query?query=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Prometheus query failed (${res.status}): ${query}`);
    setPath(input, field, extractPrometheusValue(await res.json()));
  }
  return input;
}

const args = process.argv.slice(2);
const inputPath = argValue(args, "--input");
const prometheus = argValue(args, "--prometheus") || process.env.PROMETHEUS_URL;
const window = argValue(args, "--window") || SLO_TARGETS.window;
const outPath = argValue(args, "--out");
if (!inputPath && !prometheus) usage("Provide --input <fixture.json> or --prometheus <url> / PROMETHEUS_URL.");

const input = inputPath
  ? JSON.parse(readFileSync(path.resolve(inputPath), "utf8"))
  : await collectLive(prometheus, window);
const report = buildSloReport({ ...input, window: input.window || window });
const markdown = renderSloReport(report);
if (outPath) {
  mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  writeFileSync(outPath, markdown);
  console.log(`SLO REPORT WRITTEN: ${outPath} (overall=${report.overall})`);
} else {
  process.stdout.write(markdown);
}
