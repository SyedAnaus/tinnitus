import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as I from "../../app/js/lib/intake.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const models = { response: read("../../app/models/response.json"), thi: read("../../app/models/thi.json") };
const ready = () => I.answer(I.answer(I.createSession("patient"), "safety", ["none"]), "story", { skipped: true });

// Run the interview to the end with a fixed set of answers.
function run(answers) {
  let s = ready();
  for (let guard = 0; guard < 40; guard++) {
    const step = I.plan(s, models);
    if (step.phase !== "question") return { s, step };
    const id = step.question.id;
    s = I.answer(s, id, I.isThi(id) ? answers.items[I.itemIndex(id)] : answers[id]);
  }
  throw new Error("the interview didn't finish");
}

test("safety check and description come first, then age", () => {
  let s = I.createSession("patient");
  assert.equal(I.plan(s, models).phase, "safety");
  s = I.answer(s, "safety", ["none"]);
  assert.equal(I.plan(s, models).phase, "story");
  s = I.answer(s, "story", { skipped: true });
  const step = I.plan(s, models);
  assert.equal(step.phase, "question");
  assert.equal(step.question.id, "age");
});

test("an emergency red flag stops the interview", () => {
  const s = I.answer(I.createSession("patient"), "safety", ["self_harm"]);
  assert.equal(I.plan(s, models).phase, "emergency");
});

test("a clear case stops early with a settled verdict", () => {
  const { s, step } = run({ age: 22, duration: "lt1m", side: "left", items: new Array(25).fill(4) });
  assert.equal(step.phase, "stop");
  assert.equal(step.reason, "settled");
  assert.ok(step.prediction.settled >= I.STOP_AT);
  assert.equal(step.prediction.leading, "likely");
  const asked = s.order.filter((id) => id !== "safety" && id !== "story").length;
  assert.ok(asked < 28, `asked ${asked}`);
});

test("a low-handicap older patient is called unlikely", () => {
  const { step } = run({ age: 75, duration: "gt3m", side: "both", items: new Array(25).fill(0) });
  assert.equal(step.prediction.leading, "unlikely");
});

test("the THI questions follow the learned order", () => {
  let s = I.answer(ready(), "age", 40);
  const asked = [];
  for (let k = 0; k < 6; k++) {
    const step = I.plan(s, { ...models, response: models.response });
    if (step.phase !== "question") break;
    if (I.isThi(step.question.id)) asked.push(I.itemIndex(step.question.id));
    s = I.answer(s, step.question.id, I.isThi(step.question.id) ? "sometimes" : step.question.id === "side" ? "left" : "1to3m");
  }
  assert.deepEqual(asked, models.thi.order.slice(0, asked.length));
});

test("answers from a description are never asked again, and undo removes them together", () => {
  let s = I.answer(I.createSession("patient"), "safety", ["none"]);
  s = I.answer(s, "story", { text: "..." });
  s = I.prefill(s, { age: 58, duration: "gt3m", thi7: "yes" });
  assert.ok(!I.candidates(s, models).includes("age"));
  assert.ok(!I.candidates(s, models).includes("duration"));
  assert.equal(s.items[6], 4);
  s = I.undo(s);
  assert.equal(s.answers.age, undefined);
  assert.equal(s.items[6], null);
  assert.equal(s.story, null);
});

test("a THI total given directly replaces the questionnaire", () => {
  let s = I.answer(ready(), "age", 40);
  s = I.prefill(s, { thi_total: 56 }, "chat");
  assert.equal(I.thiKnown(s), 56);
  assert.ok(!I.candidates(s, models).some(I.isThi));
});

test("skipping the questionnaire leaves the THI estimated, with a range", () => {
  let s = I.answer(I.answer(ready(), "age", 40), "thi21", "yes");
  s = I.skipThi(s);
  assert.ok(!I.candidates(s, models).some(I.isThi));
  const sum = I.summarize(s, models);
  assert.equal(sum.thiTotal, null);
  assert.ok(sum.thiEstimate.hi > sum.thiEstimate.lo);
});

test("a replay uses the fold ensemble and the THI total, and matches the stored prediction", () => {
  const pt = models.response.patients[3];
  let s = I.createSession("replay", { caseId: pt.id, fold: pt.fold });
  for (const id of ["age", "duration", "side", "thi_total"]) s = I.answer(s, id, { age: pt.age, duration: pt.duration, side: pt.side, thi_total: pt.thi }[id], "replay");
  const p = I.predict(s, models);
  assert.ok(Math.abs(p.mean - pt.reduced.mean) < 1e-4);
  assert.equal(p.leading, pt.reduced.verdict);
});

test("the expected chance of settling is a proper average", () => {
  const s = I.answer(ready(), "age", 50);
  for (const id of I.candidates(s, models)) {
    const v = I.value(s, models, id);
    assert.ok(v.settled >= 0 && v.settled <= 1 + 1e-9);
    assert.ok(v.low <= v.high);
  }
});
