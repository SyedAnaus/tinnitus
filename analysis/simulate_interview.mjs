// Experiment 2, part B: does the adaptive interview reach the same verdict as asking every question, with fewer
// questions? Runs the app's own interview engine (app/js/lib/intake.js) on 123 real patients who answered every
// THI question (Cheon 2024), using their real age, side, duration and THI answers.
//
// The THI part of the engine is refitted without each fifth of these patients (data/derived/thi_folds.json, made by
// analysis/thi_items.py), so nobody is interviewed by a THI model that learned from their own answers.
// The treatment model is the app's (trained on the 102 hospital patients, who are not in this dataset).
//
// Strategies compared, all with the same stopping rule (stop when 95% sure the verdict won't change):
//   adaptive  - the app: the question most likely to settle the verdict; THI questions in the learned order
//   fixed     - age, duration, side, then THI questions 1 to 25 in their printed order
//   (and, as a check, the adaptive interview without the minimum of 5 THI answers)
//   all       - every question (28): the reference verdict
// Writes results/exp2_interview/summary.json and interviews.csv.
// Run: node analysis/simulate_interview.mjs   (about a minute)

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import * as I from "../app/js/lib/intake.js";
import * as T from "../app/js/lib/thi.js";

const root = new URL("../", import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root)));
const response = read("app/models/response.json");
const thiApp = read("app/models/thi.json");
const { folds } = read("data/derived/thi_folds.json");
const out = new URL("results/exp2_interview/", root);
mkdirSync(out, { recursive: true });

const ready = () => I.answer(I.answer(I.createSession("patient"), "safety", ["none"]), "story", { skipped: true });
const realAnswer = (p, id) => {
  if (id === "age") return p.age;
  if (id === "side" || id === "duration") return p[id];
  return p.items[I.itemIndex(id)];
};

function interviewAdaptive(p, models) {
  let s = ready();
  for (;;) {
    const step = I.plan(s, models);
    if (step.phase === "question") s = I.answer(s, step.question.id, realAnswer(p, step.question.id));
    else return finish(s, step, models);
  }
}

// Fixed order, same stopping rule.
function interviewFixed(p, models) {
  const order = ["age", "duration", "side", ...Array.from({ length: 25 }, (_, i) => `thi${i + 1}`)];
  let s = ready();
  for (const id of order) {
    const now = I.predict(s, models);
    if (I.canStop(s, models, now)) return finish(s, { reason: "settled", prediction: now }, models);
    s = I.answer(s, id, realAnswer(p, id));
  }
  return finish(s, { reason: "complete", prediction: I.predict(s, models) }, models);
}

function finish(s, step, models) {
  const asked = s.order.filter((id) => id !== "safety" && id !== "story");
  const prediction = I.predict(s, models);
  return { asked: asked.length, thiAsked: asked.filter(I.isThi).length, verdict: prediction.leading, settled: prediction.settled,
    mean: prediction.mean, reason: step.reason, order: asked };
}

function interviewAll(p, models) {
  let s = ready();
  for (const id of ["age", "duration", "side", ...Array.from({ length: 25 }, (_, i) => `thi${i + 1}`)]) s = I.answer(s, id, realAnswer(p, id));
  const prediction = I.predict(s, models);
  return { asked: 28, verdict: prediction.leading, mean: prediction.mean, thi: T.partialSum(s.items) };
}

const rows = [];
const started = Date.now();
for (const fold of folds) {
  const thi = { ...thiApp, order: fold.order, mean: fold.mean, cov: fold.cov, sd_scale: fold.sd_scale };
  const models = { response, thi };
  for (const p of fold.test) {
    const all = interviewAll(p, models);
    const adaptive = interviewAdaptive(p, models);
    const fixed = interviewFixed(p, models);
    // Sensitivity check: the same interview without the minimum number of THI answers.
    const minimum = I.RULES.minThiItems;
    I.RULES.minThiItems = 0;
    const noMinimum = interviewAdaptive(p, models);
    I.RULES.minThiItems = minimum;
    rows.push({ id: p.id, fold: fold.fold, age: p.age, side: p.side, duration: p.duration, thi: all.thi, all, adaptive, fixed, noMinimum });
  }
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const share = (xs) => xs.filter(Boolean).length / xs.length;
function wilson(k, n) {
  const z = 1.96;
  const p = k / n;
  const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [centre - half, centre + half];
}
const strategy = (key) => {
  const same = rows.filter((r) => r[key].verdict === r.all.verdict).length;
  const counts = {};
  for (const r of rows) counts[r[key].asked] = (counts[r[key].asked] ?? 0) + 1;
  return {
    questions: mean(rows.map((r) => r[key].asked)),
    questions_median: [...rows.map((r) => r[key].asked)].sort((a, b) => a - b)[Math.floor(rows.length / 2)],
    thi_questions: mean(rows.map((r) => r[key].thiAsked)),
    same_verdict: same / rows.length,
    same_verdict_ci: wilson(same, rows.length),
    stopped_early: share(rows.map((r) => r[key].reason === "settled")),
    question_counts: counts,
    mean_abs_change: mean(rows.map((r) => Math.abs(r[key].mean - r.all.mean))),
  };
};
const verdictsAll = { likely: 0, uncertain: 0, unlikely: 0 };
for (const r of rows) verdictsAll[r.all.verdict]++;
const byVerdict = Object.fromEntries(Object.keys(verdictsAll).map((v) => {
  const sub = rows.filter((r) => r.all.verdict === v);
  return [v, sub.length ? { n: sub.length, questions: mean(sub.map((r) => r.adaptive.asked)), same: share(sub.map((r) => r.adaptive.verdict === v)) } : { n: 0 }];
}));

const summary = {
  n: rows.length, generated: new Date().toISOString().slice(0, 10), stop_at: I.STOP_AT, possible_questions: 28,
  min_thi_items: I.RULES.minThiItems,
  adaptive: strategy("adaptive"), fixed: strategy("fixed"), adaptive_no_minimum: strategy("noMinimum"),
  verdicts_with_every_question: verdictsAll, adaptive_by_verdict: byVerdict,
  first_questions: Object.entries(rows.reduce((acc, r) => {
    const k = r.adaptive.order.slice(0, 3).join(" > ");
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5),
  note: "Real answers from 123 patients at Korean medicine clinics (Cheon 2024). The THI part was refitted without each patient's fold. The treatment model is the app's, from the 102 hospital patients.",
};
writeFileSync(new URL("summary.json", out), JSON.stringify(summary, null, 1));
// The numbers the app shows on its Method page and dashboard.
const thiCheck = read("results/exp2_interview/thi_prediction.json");
writeFileSync(new URL("app/models/interview.json", root), JSON.stringify({
  n: summary.n, stop_at: summary.stop_at, possible_questions: 28,
  min_thi_items: summary.min_thi_items, adaptive: summary.adaptive, fixed: summary.fixed, adaptive_no_minimum: summary.adaptive_no_minimum,
  verdicts_with_every_question: verdictsAll, adaptive_by_verdict: byVerdict,
  thi_prediction: { learned: thiCheck.learned.map((r) => ({ k: r.k, mae: r.mae, inside80: r.inside80 })), standard: thiCheck.standard.map((r) => ({ k: r.k, mae: r.mae })) },
}));
writeFileSync(new URL("interviews.csv", out), ["id,fold,age,side,duration,thi,verdict_all,verdict_adaptive,questions_adaptive,verdict_fixed,questions_fixed",
  ...rows.map((r) => [r.id, r.fold, r.age, r.side, r.duration, r.thi, r.all.verdict, r.adaptive.verdict, r.adaptive.asked, r.fixed.verdict, r.fixed.asked].join(","))].join("\n"));

const fmt = (s) => `${s.questions.toFixed(1)} questions (median ${s.questions_median}), same verdict ${(100 * s.same_verdict).toFixed(1)}% `
  + `(95% CI ${(100 * s.same_verdict_ci[0]).toFixed(0)}-${(100 * s.same_verdict_ci[1]).toFixed(0)}%), stopped early ${(100 * s.stopped_early).toFixed(0)}%`;
console.log(`${rows.length} patients in ${((Date.now() - started) / 1000).toFixed(0)} s`);
console.log("verdicts with every question:", verdictsAll);
console.log("adaptive:", fmt(summary.adaptive));
console.log("fixed:   ", fmt(summary.fixed));
console.log("no min:  ", fmt(summary.adaptive_no_minimum));
console.log("by verdict:", JSON.stringify(byVerdict));
console.log("first questions:", JSON.stringify(summary.first_questions));
