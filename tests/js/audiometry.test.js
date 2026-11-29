import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  FREQUENCIES, createHearingTest, isDone, nextTone, pHeard, posteriors, record, summarize, thresholdAt,
} from "../../app/js/lib/audiometry.js";
import { mulberry32 } from "../../app/js/lib/rng.js";

const prior = JSON.parse(readFileSync(new URL("../../app/models/audiogram_prior.json", import.meta.url)));

function runListener(truth, seed, age = 45) {
  const random = mulberry32(seed);
  const t = createHearingTest(prior, age);
  while (!isDone(t)) {
    const { frequency, level } = nextTone(t);
    const threshold = truth[FREQUENCIES.indexOf(frequency)];
    record(t, frequency, level, random() < pHeard(level, threshold));
  }
  return { test: t, summary: summarize(t) };
}

test("psychometric function rises with level", () => {
  assert.ok(pHeard(0, 20) < 0.1);
  assert.ok(Math.abs(pHeard(20, 20) - 0.5) < 1e-9);
  assert.ok(pHeard(40, 20) > 0.9);
});

test("beliefs start broad and every belief sums to 1", () => {
  const t = createHearingTest(prior, 30);
  for (const p of posteriors(t)) assert.ok(Math.abs(p.reduce((s, v) => s + v, 0) - 1) < 1e-9);
  assert.ok(summarize(t).every((s) => s.sd > 15));
});

test("a response at 1 kHz also updates the neighbouring 2 kHz belief", () => {
  const t = createHearingTest(prior, 30);
  const before = summarize(t)[2].sd;
  for (let i = 0; i < 6; i++) record(t, 1000, 10, true);
  for (let i = 0; i < 6; i++) record(t, 1000, 0, false);
  assert.ok(summarize(t)[2].sd < before);
});

test("recovers simulated audiograms within a few dB", () => {
  const listeners = [
    [5, 5, 10, 15, 25, 30, 20], // noise notch at 4-6 kHz
    [10, 10, 15, 30, 40, 50, 55], // sloping age-related loss
    [0, 0, 5, 5, 0, 10, 5], // normal hearing
  ];
  listeners.forEach((truth, i) => {
    const { test: t, summary } = runListener(truth, 100 + i);
    const errors = summary.map((s, j) => Math.abs(s.mean - truth[j]));
    assert.ok(Math.max(...errors) < 8, `listener ${i}: errors ${errors.map((e) => e.toFixed(1))}`);
    assert.ok(t.trials.length <= t.options.maxTrials);
  });
});

test("thresholds beyond the safe maximum level are reported as out of range", () => {
  const { summary } = runListener([10, 15, 30, 50, 60, 85, 90], 7, 72);
  assert.ok(summary[5].beyondRange > 0.5 && summary[6].beyondRange > 0.5);
});

test("interpolates thresholds between test frequencies", () => {
  const summary = FREQUENCIES.map((frequency, i) => ({ frequency, mean: i * 10 }));
  assert.equal(thresholdAt(summary, 1000), 10);
  assert.ok(Math.abs(thresholdAt(summary, Math.SQRT2 * 1000) - 15) < 1e-9);
  assert.equal(thresholdAt(summary, 20000), 60);
});
