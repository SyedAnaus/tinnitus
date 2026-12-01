import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { normCdf, normInv, percentile, solveSpd } from "../../app/js/lib/stats.js";
import { emptyItems, estimate, grade, itemChances, nextItem, partialSum, remaining, totalNodes } from "../../app/js/lib/thi.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const thi = read("../../app/models/thi.json");

test("normal distribution helpers are accurate", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.959964) - 0.975) < 1e-6);
  for (const p of [0.001, 0.05, 0.3, 0.5, 0.8, 0.999]) assert.ok(Math.abs(normCdf(normInv(p)) - p) < 1e-6);
  assert.equal(percentile([1, 2, 3, 4], 50), 2.5);
});

test("the linear solver solves a symmetric system", () => {
  const A = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]];
  const x = solveSpd(A, [1, 2, 3]);
  A.forEach((row, i) => assert.ok(Math.abs(row.reduce((s, v, j) => s + v * x[j], 0) - [1, 2, 3][i]) < 1e-12));
});

test("the THI model has 25 items, a full order and a positive covariance", () => {
  assert.equal(thi.items.length, 25);
  assert.deepEqual([...thi.order].sort((a, b) => a - b), [...Array(25).keys()]);
  assert.equal(thi.sd_scale.length, 26);
  for (let i = 0; i < 25; i++) assert.ok(thi.cov[i][i] > 0);
});

test("with nothing answered, the predicted total matches the hospital patients' THI", () => {
  const r = remaining(thi, emptyItems());
  assert.ok(Math.abs(r.mean - thi.rescaled_to.mean) < 1e-3);
  assert.ok(Math.abs(r.sd - thi.rescaled_to.sd * thi.sd_scale[0]) < 1e-2);
});

test("answers move the prediction the right way and narrow it", () => {
  const order = thi.order;
  const high = emptyItems();
  const low = emptyItems();
  for (const i of order.slice(0, 5)) {
    high[i] = 4;
    low[i] = 0;
  }
  const e0 = estimate(thi, emptyItems());
  const eh = estimate(thi, high);
  const el = estimate(thi, low);
  assert.ok(eh.mean > e0.mean && el.mean < e0.mean);
  assert.ok(eh.hi - eh.lo < e0.hi - e0.lo);
  assert.equal(nextItem(thi, high), order[5]);
});

test("possible totals stay within what the remaining items allow", () => {
  const items = emptyItems();
  for (const i of thi.order.slice(0, 20)) items[i] = 4;
  const nodes = totalNodes(thi, items);
  const known = partialSum(items);
  assert.ok(nodes.every((n) => n.v >= known && n.v <= known + 20));
  assert.ok(Math.abs(nodes.reduce((s, n) => s + n.w, 0) - 1) < 1e-12);
  const full = items.map((v) => v ?? 2);
  assert.deepEqual(totalNodes(thi, full), [{ v: partialSum(full), w: 1 }]);
});

test("chances of each answer add up to 1", () => {
  const c = itemChances(thi, emptyItems(), thi.order[0]);
  assert.ok(Math.abs(c[0] + c[2] + c[4] - 1) < 1e-9);
});

test("handicap grades follow McCombe et al. 2001", () => {
  assert.equal(grade(16).label, "Slight");
  assert.equal(grade(18).label, "Mild");
  assert.equal(grade(38).label, "Moderate");
  assert.equal(grade(58).label, "Severe");
  assert.equal(grade(78).label, "Catastrophic");
});
