import assert from "node:assert/strict";
import { test } from "node:test";

import { chanceBest, choose, createBandit, posterior, update } from "../../app/js/lib/bandit.js";
import { mulberry32, normal } from "../../app/js/lib/rng.js";

test("posterior follows the normal-normal update", () => {
  let b = createBandit(["rain"], { priorMean: 0, priorSd: 2, noiseSd: 2 });
  b = update(b, "rain", 3);
  const p = posterior(b, "rain");
  // equal prior and data precision -> mean halfway between 0 and 3, variance halves
  assert.ok(Math.abs(p.mean - 1.5) < 1e-12);
  assert.ok(Math.abs(p.sd - Math.SQRT2) < 1e-12);
});

test("update does not modify the previous state", () => {
  const b = createBandit(["a", "b"]);
  update(b, "a", 2);
  assert.equal(b.arms.a.n, 0);
});

test("learns this listener's best sound", () => {
  const random = mulberry32(1);
  const truth = { pink: 0.5, notched: 2.5, rain: 1.0 };
  let b = createBandit(Object.keys(truth));
  for (let i = 0; i < 40; i++) {
    const arm = choose(b, random);
    b = update(b, arm, truth[arm] + 1.5 * normal(random));
  }
  const p = chanceBest(b, random);
  assert.ok(p.notched > 0.8, JSON.stringify(p));
});

test("only chooses from the available sounds", () => {
  const b = createBandit(["a", "b", "c"]);
  for (let i = 0; i < 50; i++) assert.notEqual(choose(b, Math.random, ["a", "b"]), "c");
});
