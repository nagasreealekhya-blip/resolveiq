// Memory-trend helpers for the soak runner (scripts/soak.mjs).
// Dependency-free so the leak-detection math is unit-tested
// (scripts/lib/soak-stats.test.mjs) instead of only exercised by a live run.
//
// Why a plain first-N vs last-N comparison misleads: the early rounds of a soak sit on
// the warm-up ramp (JIT, pools and caches filling) and the last rounds may follow a
// major-GC reclamation, so the median delta can show "growth" or shrinkage that
// reflects round timing, not a leak. The 2026-12-26 soak read +94% on first/last
// medians while the run was flat-then-reclaimed (see
// docs/verification/soak-30min-2026-12-26.md). The honest signals are the per-window
// medians across the whole run and the least-squares slope after warm-up: a leak is
// monotonic-positive; a healthy process plateaus and gets reclaimed.

/** Median of numeric values; null for an empty set. Nulls/non-finite are skipped. */
export function median(values) {
  const xs = values.filter((v) => v != null && Number.isFinite(v));
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const mb = (bytes) => +(bytes / (1024 * 1024)).toFixed(1);

/**
 * Per-window medians/min/max of an RSS series in MB.
 * `rounds` is an array of { rssBytes } objects (null samples are skipped);
 * `windowRounds` rounds per window; empty windows are omitted.
 */
export function windowMediansMB(rounds, windowRounds = 300) {
  const windows = [];
  for (let start = 0; start < rounds.length; start += windowRounds) {
    const vals = rounds
      .slice(start, start + windowRounds)
      .map((r) => r?.rssBytes)
      .filter((v) => v != null && Number.isFinite(v));
    if (!vals.length) continue;
    windows.push({
      from: start,
      to: start + Math.min(windowRounds, rounds.length - start),
      medianMB: mb(median(vals)),
      minMB: mb(Math.min(...vals)),
      maxMB: mb(Math.max(...vals)),
    });
  }
  return windows;
}

/**
 * Least-squares slope in MB per 100 rounds over an RSS series (bytes, in round order;
 * null samples are dropped, which slightly compresses the x-spacing when they occur).
 * Null when fewer than two samples or a zero-variance x-range. A leak reads positive
 * and sustained; a healthy process reads ~0 or negative (plateau + GC reclamation).
 */
export function slopeMBPer100Rounds(rssBytes) {
  const ys = rssBytes.filter((v) => v != null && Number.isFinite(v)).map(mb);
  if (ys.length < 2) return null;
  const n = ys.length;
  const mx = (n - 1) / 2;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (ys[i] - my);
    den += (i - mx) ** 2;
  }
  if (!den) return null;
  return +((num / den) * 100).toFixed(2);
}
