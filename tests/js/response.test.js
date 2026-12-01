import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { encode, ensembleOf, populationNodes, predictFor, predictKnown, verdictOf } from "../../app/js/lib/response.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const model = read("../../app/models/response.json");
const { vectors, folds } = read("../fixtures/response_vectors.json");
const one = (v) => [{ v, w: 1 }];
const nodesOf = (input) => ({ age: one(input.age), thi: one(input.thi), side: one(input.side), duration: one(input.duration) });
const x = (input) => encode(model.columns, input);

test("inputs are encoded in the model's column order", () => {
  for (const v of vectors) assert.deepEqual(x(v.input), v.x);
});

test("the ensemble's mean, range, vote and verdict match Python", () => {
  for (const v of vectors) {
    const p = predictKnown(ensembleOf(model), x(v.input), model.agree);
    for (const k of ["mean", "lo", "hi", "vote"]) assert.ok(Math.abs(p[k] - v[k]) < 1e-9, `${k}: ${p[k]} vs ${v[k]}`);
    assert.equal(p.verdict, v.verdict);
  }
});

test("the final model matches Python", () => {
  for (const v of vectors) {
    const z = model.final.intercept + model.final.coefs.reduce((s, c, j) => s + c * v.x[j], 0);
    assert.ok(Math.abs(1 / (1 + Math.exp(-z)) - v.final) < 1e-9);
  }
});

test("a replayed patient gets the prediction of the models that never trained on them", () => {
  for (const f of folds) {
    const pt = model.patients.find((p) => p.id === f.id);
    const p = predictKnown(ensembleOf(model, pt.fold), x(pt), model.agree);
    for (const k of ["mean", "lo", "hi", "vote"]) assert.ok(Math.abs(p[k] - f[k]) < 1e-9, `${k}: ${p[k]} vs ${f[k]}`);
    assert.equal(p.verdict, f.verdict);
    assert.equal(p.verdict, pt.reduced.verdict);
  }
});

test("with every answer known, the node version gives the same numbers as the direct one", () => {
  for (const v of vectors) {
    const a = predictKnown(ensembleOf(model), x(v.input), model.agree);
    const b = predictFor(model, ensembleOf(model), nodesOf(v.input));
    assert.ok(Math.abs(a.mean - b.mean) < 1e-12 && Math.abs(a.lo - b.lo) < 1e-12 && Math.abs(a.hi - b.hi) < 1e-12);
    assert.equal(b.leading, a.verdict);
    assert.equal(b.settled, 1);
  }
});

test("unknown answers widen the range and spread the verdict", () => {
  const all = { age: populationNodes(model, "age"), thi: populationNodes(model, "thi"), side: populationNodes(model, "side"), duration: populationNodes(model, "duration") };
  const p = predictFor(model, ensembleOf(model), all);
  const total = p.verdicts.likely + p.verdicts.uncertain + p.verdicts.unlikely;
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.ok(p.settled < 0.9, `with nothing known the verdict shouldn't be settled (${p.settled})`);
  const known = predictFor(model, ensembleOf(model), nodesOf({ age: 45, thi: 46, side: "left", duration: "lt1m" }));
  assert.ok(known.hi - known.lo < p.hi - p.lo);
  const quick = predictFor(model, ensembleOf(model), all, { votesOnly: true });
  assert.ok(Math.abs(quick.settled - p.settled) < 1e-9);
});

test("a verdict needs the same number of votes either way", () => {
  assert.equal(verdictOf(180, 200, 0.9), "likely");
  assert.equal(verdictOf(179, 200, 0.9), "uncertain");
  assert.equal(verdictOf(20, 200, 0.9), "unlikely");
  assert.equal(verdictOf(21, 200, 0.9), "uncertain");
});

test("higher THI scores and younger ages raise the chance of benefit", () => {
  const ens = ensembleOf(model);
  const at = (age, thi) => predictKnown(ens, x({ age, thi, side: "left", duration: "lt1m" }), model.agree).mean;
  assert.ok(at(40, 70) > at(40, 30));
  assert.ok(at(30, 50) > at(70, 50));
});
