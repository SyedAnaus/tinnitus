import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { evaluateClinical, nextClinical, somaticFeatures } from "../../app/js/lib/clinical.js";
import { answer, createSession, plan, prefill, stopAdaptive, summarize, undo } from "../../app/js/lib/interview.js";
import { evaluateRedFlags } from "../../app/js/lib/redflags.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const types = read("../../app/models/types.json");
const triage = read("../../app/models/triage.json");
const models = { types, triage };

// Answer every question the way `who` would, until the interview is done. Returns the session and the phases seen.
function run(session, who) {
  const phases = [];
  for (let i = 0; i < 80; i++) {
    const step = plan(session, models);
    phases.push(step.phase);
    if (step.phase === "done" || step.phase === "emergency") return { session, phases };
    if (step.phase === "adaptive-stop") session = stopAdaptive(session, step);
    else session = answer(session, step.question.id, who(step.question));
  }
  throw new Error("interview didn't finish");
}

const patient = (q) => ({ safety: ["none"], story: { skipped: true }, age: 58, sex: "male", hearing_self: "moderate",
  noise_difficulty: "usually", work_noise_years: "15y", firearm_rounds: "1000plus", tinnitus_problem: "big" })[q.id]
  ?? (q.kind === "multi" ? [q.none?.id ?? "none"] : q.options?.[0]?.id ?? "unsure");

test("safety first, then description, age, sex, adaptive questions, clinical questions", () => {
  const { session, phases } = run(createSession(), patient);
  assert.deepEqual(phases.slice(0, 4), ["safety", "story", "intake", "intake"]);
  const firstClinical = phases.indexOf("clinical");
  assert.ok(phases.indexOf("adaptive") < phases.indexOf("adaptive-stop") && phases.indexOf("adaptive-stop") < firstClinical);
  assert.equal(phases.at(-1), "done");
  assert.ok(session.stop.skipped.length > 0, "should stop before asking every survey question");
});

test("an emergency answer stops the interview", () => {
  const s = answer(createSession(), "safety", ["self_harm"]);
  assert.equal(plan(s, models).phase, "emergency");
});

test("answers from the description are not asked again", () => {
  let s = answer(answer(createSession(), "safety", ["none"]), "story", { text: "..." });
  s = prefill(s, { age: 40, sex: "female", sound: "hiss" });
  const step = plan(s, models);
  assert.equal(step.phase, "adaptive");
  const { phases, session } = run(s, patient);
  assert.ok(!phases.includes("intake"));
  assert.equal(session.answers.sound, "hiss");
});

test("undo removes the last answer, and a description with everything taken from it", () => {
  let s = answer(answer(createSession(), "safety", ["none"]), "story", { text: "..." });
  s = prefill(s, { age: 40, sound: "hiss" });
  s = undo(s);
  assert.equal(s.story, null);
  assert.equal(s.age, null);
  assert.equal(s.answers.sound, undefined);
  assert.deepEqual(s.order, ["safety"]);
});

test("replay mode skips the safety check, description and clinical questions", () => {
  const { phases } = run(createSession("replay"), patient);
  assert.ok(!phases.includes("safety") && !phases.includes("story") && !phases.includes("clinical"));
});

test("the summary for a noise-exposed man with hearing trouble", () => {
  const { session } = run(createSession(), patient);
  const s = summarize(session, models);
  assert.ok(s.top.type.id === "T6" || s.top.type.id === "T4", s.top.type.id);
  assert.ok(s.loss > 0.4, `hearing loss ${s.loss}`);
  assert.ok(s.clinical.steps.some((x) => x.ref === "NICE 1.5.1"), "should suggest hearing aids");
  assert.ok(s.asked < s.total);
});

test("a hearing test result sharpens the type", () => {
  const { session } = run(createSession(), patient);
  const summary = (mean) => [500, 1000, 2000, 3000, 4000, 6000, 8000].map((frequency, i) => ({ frequency, mean: mean[i] }));
  const hearing = { ears: { left: { summary: summary([15, 20, 25, 50, 60, 60, 65]) }, right: { summary: summary([15, 20, 25, 50, 55, 60, 65]) } } };
  const s = summarize(session, { ...models, hearing });
  assert.equal(s.measured.hl_grade, "mild");
  assert.equal(s.measured.asym, "no");
  assert.ok(s.pMeasured);
});

test("somatosensory features follow the Michiels 2018 consensus list", () => {
  assert.deepEqual(somaticFeatures({}), []);
  const f = somaticFeatures({ somatic_modulation: "yes", body: ["bruxism", "tmd"], onset: ["injury"] });
  assert.equal(f.length, 4);
  const one = evaluateClinical({ somatic_modulation: "yes" });
  assert.match(one.features.find((x) => x.id === "somatic").title, /A somatosensory feature/);
});

test("somatic follow-ups are only asked after a positive screen", () => {
  const base = { sound: "tone", side: "both", onset: ["none"], somatic_modulation: "no", body: ["none"] };
  assert.equal(nextClinical(base).id, "ear_symptoms");
  assert.equal(nextClinical({ ...base, body: ["neck_pain"] }).id, "somatic_together");
});

test("Meniere's pattern needs repeated 20 min-24 h spells and fluctuating symptoms", () => {
  const spells = { ear_symptoms: ["vertigo"], vertigo_duration: "20m_12h", vertigo_count: "two_plus" };
  assert.ok(evaluateClinical({ ...spells, fluctuating: "yes" }).features.some((f) => f.id === "meniere"));
  assert.ok(!evaluateClinical({ ...spells, fluctuating: "no" }).features.some((f) => f.id === "meniere"));
  assert.ok(!evaluateClinical({ ...spells, vertigo_duration: "seconds", fluctuating: "yes" }).features.some((f) => f.id === "meniere"));
});

test("pulsatile tinnitus gets imaging; symmetric tinnitus without other signs doesn't", () => {
  assert.ok(evaluateClinical({ sound: "pulse", heartbeat: "yes" }).steps.some((s) => s.ref === "NICE 1.4.9"));
  assert.ok(evaluateClinical({ sound: "tone", side: "both" }).steps.some((s) => s.ref === "NICE 1.4.8"));
  assert.ok(evaluateClinical({ sound: "tone", side: "left" }).steps.some((s) => s.ref === "NICE 1.4.7"));
});

test("hearing aids follow NICE 1.5.1-1.5.3", () => {
  const ref = (loss, communication) => evaluateClinical({}, { lossProbability: loss, communication }).steps.find((s) => s.ref?.startsWith("NICE 1.5."))?.ref;
  assert.equal(ref(0.8, true), "NICE 1.5.1");
  assert.equal(ref(0.3, false), "NICE 1.5.2");
  assert.equal(ref(0.05, false), "NICE 1.5.3");
});

test("red flags come most serious first", () => {
  const flags = evaluateRedFlags({ ear_pain: "yes", sudden_hearing_loss: "yes", self_harm: "yes" });
  assert.deepEqual(flags.map((f) => f.level), ["emergency", "urgent", "soon"]);
  assert.match(flags[0].advice, /988/);
  assert.deepEqual(evaluateRedFlags({ self_harm: "no" }), []);
});
