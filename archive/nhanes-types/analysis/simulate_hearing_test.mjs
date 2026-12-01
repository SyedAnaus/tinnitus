// Hearing-test validation: the app's Bayesian test vs. the standard clinical method (modified
// Hughson-Westlake: down 10 dB after a response, up 5 dB after a miss, threshold = lowest level
// heard on 2 ascending presentations, each frequency starting 10 dB above the previous threshold). Virtual listeners have real NHANES audiograms (plus a
// random offset of up to +/-2.5 dB, so true thresholds don't sit on the clinic's 5 dB grid).
//
// Two scenarios: "model-matched" listeners behave exactly as the Bayesian test assumes; "messier"
// listeners have a shallower psychometric function and more false alarms and misses.
// Run analysis/audiogram_prior.py first. Writes results/hearing_test_sim/.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { DEFAULTS, FREQUENCIES, createHearingTest, isDone, nextTone, pHeard, record, summarize } from "../app/js/lib/audiometry.js";
import { mulberry32 } from "../app/js/lib/rng.js";

const root = new URL("../", import.meta.url);
const prior = JSON.parse(readFileSync(new URL("app/models/audiogram_prior.json", root)));
const listeners = JSON.parse(readFileSync(new URL("data/derived/sample_audiograms.json", root))).slice(0, 300);
const outDir = new URL("results/hearing_test_sim/", root);

const SCENARIOS = {
  "model-matched": { slope: DEFAULTS.slope, guess: DEFAULTS.guess, lapse: DEFAULTS.lapse },
  messier: { slope: 4, guess: 0.06, lapse: 0.06 },
};
const MIN = DEFAULTS.levelMin;
const MAX = DEFAULTS.levelMax;
const MEASURABLE = MAX - 5; // thresholds above this can't be measured within the safe level range

function bayesian(truth, age, listener, random) {
  const t = createHearingTest(prior, age);
  while (!isDone(t)) {
    const { frequency, level } = nextTone(t);
    record(t, frequency, level, random() < pHeard(level, truth[FREQUENCIES.indexOf(frequency)], listener));
  }
  const s = summarize(t);
  return { tones: t.trials.length, estimates: s.map((x) => x.mean), lo: s.map((x) => x.lo), hi: s.map((x) => x.hi) };
}

function hughsonWestlake(truth, listener, random) {
  let tones = 0;
  let start = 30;
  const estimates = new Array(FREQUENCIES.length);
  for (const f of [1000, 2000, 3000, 4000, 6000, 8000, 500]) {
    const threshold = truth[FREQUENCIES.indexOf(f)];
    const present = (level) => {
      tones++;
      return random() < pHeard(level, threshold, listener);
    };
    // Start at 30 dB for the first frequency and 10 dB above the previous threshold after that;
    // go up until the tone is heard (20 dB steps at the first frequency, 10 dB after).
    let level = start;
    while (!present(level) && level < MAX) level = Math.min(MAX, level + (f === 1000 ? 20 : 10));
    const ascendingHits = new Map();
    let lastHeard = true;
    let result = null;
    let floorHits = 0;
    let ceilingMisses = 0;
    for (let n = 0; n < 40 && result === null; n++) {
      level = lastHeard ? Math.max(MIN, level - 10) : Math.min(MAX, level + 5);
      const ascending = !lastHeard;
      const heard = present(level);
      if (ascending && heard) {
        const hits = (ascendingHits.get(level) ?? 0) + 1;
        ascendingHits.set(level, hits);
        if (hits >= 2) result = level;
      }
      if (level === MIN && heard && ++floorHits >= 2) result = MIN;
      if (level === MAX && !heard && ++ceilingMisses >= 2) result = MAX + 5;
      lastHeard = heard;
    }
    estimates[FREQUENCIES.indexOf(f)] = result ?? level;
    start = Math.min(MAX, Math.max(MIN, (result ?? level) + 10));
  }
  return { tones, estimates };
}

const errorRows = ["scenario,method,listener,frequency,true,estimate,error,in_interval"];
const testRows = ["scenario,method,listener,tones"];
const summary = {};
for (const [scenario, listener] of Object.entries(SCENARIOS)) {
  const random = mulberry32(2026);
  const acc = { bayesian: { tones: [], errors: [], covered: 0 }, clinical: { tones: [], errors: [] } };
  listeners.forEach(({ age, thresholds }, id) => {
    const truth = thresholds.map((v) => v + (random() * 5 - 2.5));
    const runs = { bayesian: bayesian(truth, age, listener, random), clinical: hughsonWestlake(truth, listener, random) };
    for (const [method, r] of Object.entries(runs)) {
      acc[method].tones.push(r.tones);
      testRows.push(`${scenario},${method},${id},${r.tones}`);
      truth.forEach((t, i) => {
        if (t > MEASURABLE) return;
        const error = r.estimates[i] - t;
        const inside = r.lo ? t >= r.lo[i] && t <= r.hi[i] : "";
        if (inside === true) acc[method].covered++;
        acc[method].errors.push(error);
        errorRows.push(`${scenario},${method},${id},${FREQUENCIES[i]},${t.toFixed(2)},${r.estimates[i].toFixed(2)},${error.toFixed(2)},${inside}`);
      });
    }
  });
  summary[scenario] = Object.fromEntries(Object.entries(acc).map(([method, a]) => {
    const abs = a.errors.map(Math.abs);
    const tones = [...a.tones].sort((x, y) => x - y);
    return [method, {
      listeners: a.tones.length,
      thresholds: a.errors.length,
      tones_mean: mean(a.tones),
      tones_median: tones[Math.floor(tones.length / 2)],
      mean_abs_error_db: mean(abs),
      rmse_db: Math.sqrt(mean(a.errors.map((e) => e * e))),
      bias_db: mean(a.errors),
      within_5db: abs.filter((e) => e <= 5).length / abs.length,
      within_10db: abs.filter((e) => e <= 10).length / abs.length,
      ...(method === "bayesian" ? { interval_95_coverage: a.covered / a.errors.length } : {}),
    }];
  }));
}

mkdirSync(outDir, { recursive: true });
writeFileSync(new URL("summary.json", outDir), JSON.stringify(summary, null, 1));
writeFileSync(new URL("errors.csv", outDir), errorRows.join("\n"));
writeFileSync(new URL("tones.csv", outDir), testRows.join("\n"));
for (const [scenario, methods] of Object.entries(summary)) {
  console.log(`== ${scenario} listeners`);
  for (const [method, s] of Object.entries(methods)) {
    console.log(`  ${method.padEnd(9)} tones ${s.tones_mean.toFixed(1)} (median ${s.tones_median})  |error| ${s.mean_abs_error_db.toFixed(2)} dB  ` +
      `RMSE ${s.rmse_db.toFixed(2)}  within 5 dB ${(100 * s.within_5db).toFixed(1)}%` +
      (s.interval_95_coverage !== undefined ? `  95% interval covers truth ${(100 * s.interval_95_coverage).toFixed(1)}%` : ""));
  }
}

function mean(a) {
  return a.reduce((s, v) => s + v, 0) / a.length;
}
