import assert from "node:assert/strict";
import { test } from "node:test";

import { understand } from "../../app/js/lib/nlu.js";

test("reads a typical description", () => {
  const { answers } = understand("I'm a 52 year old woman. I've had a high-pitched ringing in my left ear for about 3 years. "
    + "It's worse at night and gets louder when I clench my jaw. I worked in a factory for 20 years.");
  assert.equal(answers.age, 52);
  assert.equal(answers.sex, "female");
  assert.equal(answers.sound, "tone");
  assert.equal(answers.side, "left");
  assert.equal(answers.tinnitus_duration, "1to4y");
  assert.equal(answers.tinnitus_sleep, "yes");
  assert.equal(answers.somatic_modulation, "yes");
  assert.equal(answers.work_noise_years, "15y");
});

test("doesn't confuse age, work years and tinnitus years", () => {
  const { answers } = understand("I worked construction for 8 years, and I have had a ringing for two years now");
  assert.equal(answers.tinnitus_duration, "1to4y");
  assert.equal(answers.work_noise_years, "5to14y");
  assert.equal(answers.age, undefined);
});

test("respects negation", () => {
  const { answers } = understand("No dizziness, never had ear infections, and I sleep fine.");
  assert.equal(answers.ear_symptoms, undefined);
  assert.equal(answers.ear_infections, "no");
  assert.equal(answers.tinnitus_sleep, "no");
});

test("'can't sleep' and 'can't concentrate' are impacts, not negations", () => {
  const { answers } = understand("It's constant, I can't sleep and can't concentrate at work");
  assert.equal(answers.tinnitus_sleep, "yes");
  assert.deepEqual(answers.impact, ["concentration"]);
  assert.equal(answers.tinnitus_frequency, "always");
});

test("pulsing in time with the heartbeat", () => {
  const { answers } = understand("A whooshing sound in time with my heartbeat, mostly in the right ear");
  assert.equal(answers.sound, "pulse");
  assert.equal(answers.heartbeat, "yes");
  assert.equal(answers.side, "right");
});

test("'left' as a verb isn't an ear", () => {
  assert.equal(understand("I left my job last year").answers.side, undefined);
});

test("self-harm is caught whatever the question", () => {
  const q = { id: "tinnitus_problem", options: [{ id: "big", label: "A big problem" }] };
  assert.equal(understand("honestly I don't want to live like this", { expecting: q }).crisis, true);
  assert.equal(understand("it's annoying").crisis, false);
});

test("short replies to the current question", () => {
  const yesNo = { id: "ear_infections", options: [{ id: "no", label: "No" }, { id: "yes", label: "Yes" }] };
  assert.equal(understand("yeah", { expecting: yesNo }).expected, "yes");
  assert.equal(understand("nope", { expecting: yesNo }).expected, "no");
  assert.equal(understand("no idea", { expecting: yesNo }).expected, "unsure");
  const duration = { id: "tinnitus_duration", options: [{ id: "lt3m", label: "Less than 3 months" }, { id: "10y", label: "10 years or more" }] };
  assert.equal(understand("since I was a kid", { expecting: duration }).expected, "10y");
  const freq = { id: "tinnitus_frequency", options: [{ id: "daily", label: "At least once a day" }, { id: "always", label: "Almost always" }] };
  assert.equal(understand("almost always", { expecting: freq }).expected, "always");
});

test("sudden hearing loss in free text raises the urgent flag", () => {
  assert.ok(understand("I woke up one morning and couldn't hear out of my right ear").flags.includes("sudden_hearing_loss"));
  assert.deepEqual(understand("my hearing has been slowly getting worse for years").flags, []);
  assert.ok(understand("I suddenly lost my hearing in my right ear last week").flags.includes("sudden_hearing_loss"));
});
