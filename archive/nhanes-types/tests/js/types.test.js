import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  bestQuestion, candidates, infoGain, lossProbability, measuredIndicators, observations, posterior, predictedAudiogram,
  simulateInterview, stopReason,
} from "../../app/js/lib/types.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const model = read("../../app/models/types.json");
const triage = read("../../app/models/triage.json");
const { vectors, measured } = read("../fixtures/types_vectors.json");

// The fixture lists the questions asked; ones without a usable answer count as "not sure".
const answersOf = (v) => Object.fromEntries(v.asked.map((id) => [id, v.answers[id] ?? "unsure"]));

test("type probabilities match the Python model", () => {
  for (const v of vectors) {
    const p = posterior(model, observations(model, { age: v.age, answers: answersOf(v) }));
    p.forEach((x, k) => assert.ok(Math.abs(x - v.posterior[k]) < 1e-9, `${x} vs ${v.posterior[k]}`));
  }
});

test("information gain of every remaining question matches Python", () => {
  for (const v of vectors) {
    const answers = answersOf(v);
    const p = posterior(model, observations(model, { age: v.age, answers }));
    assert.deepEqual(candidates(model, answers).sort(), Object.keys(v.gains).sort());
    for (const [id, gain] of Object.entries(v.gains)) assert.ok(Math.abs(infoGain(model, p, id) - gain) < 1e-9, id);
  }
});

test("hearing-loss estimate with unanswered questions matches Python", () => {
  for (const v of vectors) {
    const prob = lossProbability(model, triage, "hearing_loss", { age: v.age, answers: answersOf(v) });
    assert.ok(Math.abs(prob - v.hearing_loss) < 1e-9, `${prob} vs ${v.hearing_loss}`);
  }
});

test("the adaptive interview asks the same questions, in the same order, as the evaluated one", () => {
  for (const v of vectors) {
    const { order } = simulateInterview(model, { age: v.age, answers: v.interview.full_answers });
    assert.deepEqual(order, v.interview.order);
  }
});

test("measured hearing pattern uses the same rules as the analysis", () => {
  for (const m of measured) assert.deepEqual(measuredIndicators(m.audiogram), m.expected);
});

test("probabilities sum to 1 and asking always lowers expected uncertainty", () => {
  const p = posterior(model, observations(model, { age: 50, answers: { sex: "male" } }));
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  const { best, gains } = bestQuestion(model, p, { sex: "male" });
  assert.ok(best.gain > 0);
  assert.ok(Object.values(gains).every((g) => g >= -1e-12));
});

test("a follow-up is only asked when it applies", () => {
  assert.ok(!candidates(model, { work_noise_years: "none" }).includes("work_very_loud"));
  assert.ok(!candidates(model, { work_noise_years: "unsure" }).includes("work_very_loud"));
  assert.ok(candidates(model, { work_noise_years: "15y" }).includes("work_very_loud"));
});

test("stops when sure, or when nothing is worth asking", () => {
  const sure = model.prior.map((_, k) => (k === 0 ? 0.95 : 0.01));
  assert.equal(stopReason(model, sure, { id: "x", gain: 1 }), "sure");
  assert.equal(stopReason(model, model.prior, { id: "x", gain: 0.001 }), "no-gain");
  assert.equal(stopReason(model, model.prior, null), "exhausted");
});

test("the expected audiogram is a mixture of the types' audiograms", () => {
  const onlyFirst = model.prior.map((_, k) => (k === 0 ? 1 : 0));
  const a = predictedAudiogram(model, onlyFirst);
  a.forEach((pt, i) => assert.ok(Math.abs(pt.mean - model.types[0].audiogram.mean[i]) < 1e-9));
});
