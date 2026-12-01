import assert from "node:assert/strict";
import { test } from "node:test";

import { durationOption, understand } from "../../app/js/lib/nlu.js";

const story = { id: "story", kind: "text" };
const q = (id, options = []) => ({ id, kind: "single", options: options.map((o) => ({ id: o, label: o })) });

test("a description fills in age, ear and how long", () => {
  const r = understand("I'm 58, constant ringing in my left ear for 2 years", { expecting: story });
  assert.equal(r.answers.age, 58);
  assert.equal(r.answers.side, "left");
  assert.equal(r.answers.duration, "gt3m");
});

test("ages are not mistaken for durations", () => {
  const r = understand("I'm a 45-year-old and it started 2 weeks ago", { expecting: story });
  assert.equal(r.answers.age, 45);
  assert.equal(r.answers.duration, "lt1m");
});

test("duration options follow the study's groups", () => {
  assert.equal(durationOption(0.5), "lt1m");
  assert.equal(durationOption(2), "1to3m");
  assert.equal(durationOption(3), "1to3m");
  assert.equal(durationOption(6), "gt3m");
});

test("a description never fills in single THI questions (people only mention the symptoms they have)", () => {
  const r = understand("It keeps me awake at night and makes me anxious and frustrated.", { expecting: story });
  assert.ok(!Object.keys(r.answers).some((id) => /^thi\d+$/.test(id)));
});

test("yes, sometimes and no answers to a THI question", () => {
  const item = { id: "thi7", kind: "single", options: [] };
  assert.equal(understand("yeah definitely", { expecting: item }).expected, "yes");
  assert.equal(understand("only occasionally", { expecting: item }).expected, "sometimes");
  assert.equal(understand("not really", { expecting: item }).expected, "no");
  assert.equal(understand("I'm not sure", { expecting: item }).expected, "unsure");
});

test("a THI total can be typed", () => {
  assert.equal(understand("My THI score was 56").answers.thi_total, 56);
  assert.equal(understand("thi 34").answers.thi_total, 34);
  assert.equal(understand("this is fine").answers.thi_total, undefined);
});

test("one-word answers to the ear and duration questions", () => {
  assert.equal(understand("both", { expecting: q("side", ["left", "right", "both"]) }).expected, "both");
  assert.equal(understand("the right one", { expecting: q("side", ["left", "right", "both"]) }).expected, "right");
  assert.equal(understand("a few weeks", { expecting: q("duration") }).expected, "lt1m");
  assert.equal(understand("years", { expecting: q("duration") }).expected, "gt3m");
});

test("crisis language is always caught", () => {
  assert.equal(understand("some days I want to die").crisis, true);
  assert.equal(understand("it's annoying").crisis, false);
});

test("red flags in free text", () => {
  assert.deepEqual(understand("I suddenly lost my hearing overnight").flags, ["sudden_hearing_loss"]);
});
