import assert from "node:assert/strict";
import { test } from "node:test";

import { answer, consistency, createPitchMatch, currentPair, estimate, isDone, octaveOptions } from "../../app/js/lib/pitch-match.js";

function matchFor(tinnitusHz) {
  let m = createPitchMatch();
  while (!isDone(m)) {
    const { a, b } = currentPair(m);
    const closer = Math.abs(Math.log2(a / tinnitusHz)) < Math.abs(Math.log2(b / tinnitusHz)) ? "a" : "b";
    m = answer(m, closer);
  }
  return estimate(m);
}

test("a listener who always answers correctly is matched within one semitone", () => {
  for (const hz of [300, 1000, 4000, 6500, 11000]) {
    const est = matchFor(hz);
    assert.ok(12 * Math.abs(Math.log2(est / hz)) < 1, `${hz} -> ${est}`);
  }
});

test("octave options stay inside the playable range", () => {
  assert.deepEqual(octaveOptions(8000), [4000, 8000]);
  assert.deepEqual(octaveOptions(1000), [500, 1000, 2000]);
});

test("consistency spots octave confusion", () => {
  assert.equal(consistency([6000, 6100]).rating, "consistent");
  assert.equal(consistency([3000, 6000]).rating, "octave confusion");
  assert.equal(consistency([3000, 4500]).rating, "inconsistent");
  assert.ok(Math.abs(consistency([2000, 8000]).hz - 4000) < 1e-9);
});
