#!/usr/bin/env node
// Soak runner: repeats the authenticated mixed-endpoint load test for a fixed
// duration and samples the API's resident memory from the /metrics endpoint
// after every round, so a slow leak shows up as a monotonic RSS trend.
//
// Usage: node scripts/soak.mjs [minutes] [concurrency] [requestsPerRound]
// Env:   API       API base URL (default http://localhost:4000/api/v1)
//        SOAK_OUT  optional path for a JSON report
//
// Requires a running API (and database). The /metrics endpoint is open outside
// production; with METRICS_TOKEN set, pass METRICS_TOKEN too.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { windowMediansMB, slopeMBPer100Rounds } from "./lib/soak-stats.mjs";

const MINUTES = Number(process.argv[2] || process.env.SOAK_MINUTES || 30);
const CONC = Number(process.argv[3] || process.env.SOAK_CONCURRENCY || 25);
const REQ = Number(process.argv[4] || process.env.SOAK_REQUESTS || 100);
const API = process.env.API || "http://localhost:4000/api/v1";
const LOAD = fileURLToPath(new URL("./load-test-auth.mjs", import.meta.url));
const OUT = process.env.SOAK_OUT || "";

function runLoad() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [LOAD, String(CONC), String(REQ)], { env: process.env });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      try {
        resolve(JSON.parse(out.slice(out.indexOf("{"))));
      } catch {
        reject(new Error(`load round failed (exit ${code}): ${(err || out).trim()}`));
      }
    });
  });
}

async function sampleMemory() {
  const headers = process.env.METRICS_TOKEN ? { authorization: `Bearer ${process.env.METRICS_TOKEN}` } : {};
  try {
    const r = await fetch(`${API}/metrics`, { headers });
    if (!r.ok) return null;
    const text = await r.text();
    const pick = (name) => {
      const m = text.match(new RegExp(`^${name}\\s+([\\d.e+]+)$`, "m"));
      return m ? Number(m[1]) : null;
    };
    return {
      rssBytes: pick("process_resident_memory_bytes"),
      heapUsedBytes: pick("nodejs_heap_used_bytes"),
      uptimeSeconds: pick("process_uptime_seconds"),
    };
  } catch {
    return null;
  }
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const mb = (b) => (b == null ? null : +(b / 1024 / 1024).toFixed(1));

const rounds = [];
const startedAt = Date.now();
const deadline = startedAt + MINUTES * 60_000;

while (Date.now() < deadline) {
  const elapsedMin = ((Date.now() - startedAt) / 60_000).toFixed(1);
  let round;
  try {
    round = await runLoad();
  } catch (e) {
    console.error(`[${elapsedMin}m] ${e.message}`);
    process.exitCode = 1;
    continue;
  }
  const mem = await sampleMemory();
  rounds.push({
    at: new Date().toISOString(),
    ...round,
    ...(mem || {}),
  });
  console.log(
    `[${elapsedMin}m] round ${rounds.length}: ${round.requests} req, ${round.errors} err, ` +
      `p50 ${round.p50ms}ms p95 ${round.p95ms}ms p99 ${round.p99ms}ms, ${round.throughputRps} rps` +
      (mem ? `, rss ${mb(mem.rssBytes)}MB heap ${mb(mem.heapUsedBytes)}MB` : ", rss n/a"),
  );
}

const rss = rounds.map((r) => r.rssBytes).filter((v) => v != null);
const first = median(rss.slice(0, 5));
const last = median(rss.slice(-5));
// Honest memory trend: per-window medians + post-warm-up slope. The first/last-5 medians
// below can straddle the warm-up ramp or a post-GC tail and misread in both directions
// (the 2026-12-26 soak read +94% "growth" on a flat-then-reclaimed run - see
// docs/verification/soak-30min-2026-12-26.md). A leak is monotonic-positive; a healthy
// process plateaus and gets reclaimed.
const warmupSkip = Math.min(100, rounds.length);
const postWarmup = rounds.slice(warmupSkip).map((r) => r.rssBytes);
const summary = {
  minutes: MINUTES,
  concurrency: CONC,
  requestsPerRound: REQ,
  rounds: rounds.length,
  requests: rounds.reduce((n, r) => n + r.requests, 0),
  errors: rounds.reduce((n, r) => n + r.errors, 0),
  worstP95ms: rounds.length ? Math.max(...rounds.map((r) => r.p95ms)) : null,
  worstP99ms: rounds.length ? Math.max(...rounds.map((r) => r.p99ms)) : null,
  rss: rss.length
    ? {
        firstMedianMB: mb(first),
        lastMedianMB: mb(last),
        minMB: mb(Math.min(...rss)),
        maxMB: mb(Math.max(...rss)),
        growthPct: first ? +(((last - first) / first) * 100).toFixed(1) : null,
      }
    : null,
  memory: {
    windowsMB: windowMediansMB(rounds, 300),
    slopeMBPer100Rounds: slopeMBPer100Rounds(postWarmup),
    warmupRoundsSkipped: warmupSkip,
  },
};

console.log("\nSOAK SUMMARY");
console.log(JSON.stringify(summary, null, 2));
const mem = summary.memory;
if (mem.windowsMB.length) {
  console.log(`RSS window medians (MB): ${mem.windowsMB.map((w) => w.medianMB).join(" -> ")}`);
}
if (mem.slopeMBPer100Rounds !== null) {
  const trend = mem.slopeMBPer100Rounds > 0
    ? "WARNING: upward RSS trend - investigate for a leak"
    : "no upward RSS trend (plateau/reclamation)";
  console.log(`Post-warm-up RSS slope: ${mem.slopeMBPer100Rounds} MB/100 rounds - ${trend}`);
}
if (summary.errors > 0) process.exitCode = 1;
if (OUT) {
  writeFileSync(OUT, JSON.stringify({ summary, rounds }, null, 2));
  console.log(`report written to ${OUT}`);
}
