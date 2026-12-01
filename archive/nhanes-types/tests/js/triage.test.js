import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isAsked, predict, resolvedAnswer } from "../../app/js/lib/triage.js";

const model = JSON.parse(readFileSync(new URL("../../app/models/triage.json", import.meta.url)));
const vectors = JSON.parse(readFileSync(new URL("../fixtures/triage_vectors.json", import.meta.url)));

test("matches scikit-learn predictions exactly", () => {
  for (const v of vectors) {
    for (const [target, expected] of Object.entries(v.expected)) {
      const { probability } = predict(model, target, v.answers, v.age);
      assert.ok(Math.abs(probability - expected) < 1e-9, `${target}: ${probability} vs ${expected}`);
    }
  }
});

test("tinnitus follow-ups are skipped and coded 'none' when there is no tinnitus", () => {
  const answers = { tinnitus: "no", tinnitus_problem: "big" };
  assert.equal(isAsked(model, answers, "tinnitus_problem"), false);
  assert.equal(resolvedAnswer(model, answers, "tinnitus_problem"), "none");
  assert.equal(isAsked(model, { tinnitus: "yes" }, "tinnitus_problem"), true);
});

test("'unsure' uses the most common answer", () => {
  const q = model.questions.find((x) => x.id === "ear_infections");
  assert.equal(resolvedAnswer(model, { ear_infections: "unsure" }, "ear_infections"), q.default);
});

test("risk rises with age and with reported hearing trouble", () => {
  const base = { sex: "female", hearing_self: "excellent", tinnitus: "no" };
  const young = predict(model, "hearing_loss", base, 25).probability;
  const old = predict(model, "hearing_loss", base, 75).probability;
  const trouble = predict(model, "hearing_loss", { ...base, hearing_self: "moderate" }, 75).probability;
  assert.ok(young < old && old < trouble);
});

test("confidence level matches the probability range and contributions cover every question", () => {
  const r = predict(model, "hf_hearing_loss", { tinnitus: "yes", work_noise_years: "15y" }, 60);
  assert.ok(r.probability >= r.level.min && r.probability < r.level.max);
  assert.equal(r.contributions.length, model.questions.length + 1); // + age
});
