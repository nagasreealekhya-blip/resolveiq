// Unit tests for the soak memory-trend helpers (scripts/lib/soak-stats.mjs).
// Run: node --test scripts/lib/soak-stats.test.mjs  (dependency-free, like the other script libs).
import test from "node:test";
import assert from "node:assert/strict";
import { median, windowMediansMB, slopeMBPer100Rounds } from "./soak-stats.mjs";

const MB = 1024 * 1024;
const bytes = (mbValue) => mbValue * MB;

test("median: empty or all-null input returns null", () => {
  assert.equal(median([]), null);
  assert.equal(median([null, undefined, NaN, Infinity]), null);
});

test("median: odd and even counts, nulls skipped", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([null, 10, 20]), 15);
});

test("windowMediansMB: splits the series and reports median/min/max in MB", () => {
  const rounds = [bytes(100), bytes(200), bytes(300), bytes(400)].map((rssBytes) => ({ rssBytes }));
  const windows = windowMediansMB(rounds, 2);
  assert.equal(windows.length, 2);
  assert.deepEqual(
    { medianMB: windows[0].medianMB, minMB: windows[0].minMB, maxMB: windows[0].maxMB },
    { medianMB: 150, minMB: 100, maxMB: 200 },
  );
  assert.equal(windows[1].medianMB, 350);
  assert.equal(windows[0].from, 0);
  assert.equal(windows[1].from, 2);
});

test("windowMediansMB: null samples are skipped and empty windows omitted; partial last window kept", () => {
  const rounds = [{ rssBytes: null }, { rssBytes: bytes(200) }, { rssBytes: null }, { rssBytes: null }];
  const windows = windowMediansMB(rounds, 2);
  assert.equal(windows.length, 1); // second window has no samples -> omitted
  assert.equal(windows[0].medianMB, 200);
  assert.equal(windowMediansMB([], 300).length, 0);
  const partial = windowMediansMB([{ rssBytes: bytes(10) }, { rssBytes: bytes(30) }], 300);
  assert.equal(partial.length, 1);
  assert.equal(partial[0].to, 2);
});

test("slopeMBPer100Rounds: constant series reads zero", () => {
  assert.equal(slopeMBPer100Rounds(Array.from({ length: 10 }, () => bytes(340))), 0);
});

test("slopeMBPer100Rounds: exact linear growth reads +MB per 100 rounds", () => {
  // +0.1 MB per round, kept on the 1-decimal MB grid so the rounding is exact.
  const series = Array.from({ length: 50 }, (_, i) => bytes(100 + i * 0.1));
  assert.equal(slopeMBPer100Rounds(series), 10);
  const declining = Array.from({ length: 50 }, (_, i) => bytes(340 - i * 0.1));
  assert.equal(slopeMBPer100Rounds(declining), -10);
});

test("slopeMBPer100Rounds: fewer than two samples or all-null returns null", () => {
  assert.equal(slopeMBPer100Rounds([]), null);
  assert.equal(slopeMBPer100Rounds([bytes(100)]), null);
  assert.equal(slopeMBPer100Rounds([null, null]), null);
});

test("slopeMBPer100Rounds: a sustained rise (leak shape) reads clearly positive", () => {
  const leak = Array.from({ length: 600 }, (_, i) => bytes(150 + i * 0.5));
  assert.ok(slopeMBPer100Rounds(leak) > 40);
});

test("slopeMBPer100Rounds: warm-up ramp, flat plateau then a GC drop reads non-positive", () => {
  // The 2026-12-26 soak shape: ramp up, long flat plateau, reclamation at the tail.
  const ramp = Array.from({ length: 50 }, (_, i) => bytes(120 + i * 4.4)); // 120 -> ~338
  const plateau = Array.from({ length: 300 }, () => bytes(340));
  const reclaimed = Array.from({ length: 100 }, (_, i) => bytes(300 - i)); // 300 -> 201
  const slope = slopeMBPer100Rounds([...ramp, ...plateau, ...reclaimed]);
  assert.ok(slope !== null && slope < 0, `expected a non-positive slope, got ${slope}`);
});
