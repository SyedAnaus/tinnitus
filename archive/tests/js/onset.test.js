import assert from "node:assert/strict";
import { test } from "node:test";

import { detectOnset } from "../../app/js/lib/onset.js";
import { mulberry32, normal } from "../../app/js/lib/rng.js";

const SR = 48000;

// Background noise, a 4 kHz beep starting at 300 ms and a 180 Hz motor hum that ramps up from 337 ms.
function recording({ beepAt = 0.3, buzzAt = 0.337, seconds = 0.8 } = {}) {
  const random = mulberry32(3);
  const x = new Float64Array(Math.round(seconds * SR));
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    let v = 0.01 * normal(random);
    if (t >= beepAt && t < beepAt + 0.06) v += 0.2 * Math.min(1, (t - beepAt) / 0.002) * Math.sin(2 * Math.PI * 4000 * t);
    if (t >= buzzAt) v += 0.15 * Math.min(1, (t - buzzAt) / 0.02) * Math.sin(2 * Math.PI * 180 * t);
    x[i] = v;
  }
  return x;
}

test("times the beep and the buzz separately in one recording", () => {
  const x = recording();
  const opts = { noiseEnd: Math.round(0.2 * SR), searchStart: Math.round(0.2 * SR) };
  const beep = detectOnset(x, SR, { center: 4000, q: 6 }, opts);
  const buzz = detectOnset(x, SR, { low: 80, high: 400 }, opts);
  assert.ok(Math.abs(beep.index / SR - 0.3) < 0.002, `beep at ${(beep.index / SR) * 1000} ms`);
  assert.ok(Math.abs(buzz.index / SR - 0.337) < 0.005, `buzz at ${(buzz.index / SR) * 1000} ms`);
});

test("a faint leak of motor rattle into the beep band does not trigger the beep detector", () => {
  // Bluetooth case: the buzz (with a little 4 kHz rattle) comes 170 ms before the beep.
  const x = recording({ beepAt: 0.5, buzzAt: 0.33 });
  const random = mulberry32(5);
  for (let i = Math.round(0.33 * SR); i < x.length; i++) x[i] += 0.01 * normal(random) * Math.sin(2 * Math.PI * 4000 * (i / SR));
  const opts = { noiseEnd: Math.round(0.2 * SR), searchStart: Math.round(0.2 * SR), relative: 0.25 };
  const beep = detectOnset(x, SR, { center: 4000, q: 6 }, opts);
  assert.ok(Math.abs(beep.index / SR - 0.5) < 0.002, `beep at ${(beep.index / SR) * 1000} ms`);
});

test("returns null when nothing rises above the noise", () => {
  const random = mulberry32(9);
  const x = Float64Array.from({ length: SR / 2 }, () => 0.01 * normal(random));
  const r = detectOnset(x, SR, { center: 4000 }, { noiseEnd: SR / 5 });
  assert.equal(r.index, null);
});
