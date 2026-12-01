// The Tinnitus Handicap Inventory (THI; Newman, Jacobson & Spitzer 1996): 25 questions answered yes (4 points),
// sometimes (2) or no (0), total 0-100.
//
// NOVA-T asks the most revealing questions first and predicts what the unanswered ones would add. The 25 answers are
// modelled as a multivariate normal distribution learned from 123 patients who answered every item (analysis/thi_items.py,
// app/models/thi.json). Given some answers, the remaining total has a normal distribution worked out exactly
// (Gaussian conditioning), with its spread widened by the factor that made the ranges honest for new people.

import { normCdf, normInv, solveSpd } from "./stats.js";

export const ITEM_COUNT = 25;
export const ANSWERS = [
  { id: "yes", score: 4, label: "Yes" },
  { id: "sometimes", score: 2, label: "Sometimes" },
  { id: "no", score: 0, label: "No" },
];
export const scoreOf = (id) => ANSWERS.find((a) => a.id === id)?.score ?? null;
export const answerOf = (score) => ANSWERS.find((a) => a.score === score)?.id ?? null;

export const emptyItems = () => new Array(ITEM_COUNT).fill(null);
export const answered = (items) => items.flatMap((v, i) => (v == null ? [] : [i]));
export const partialSum = (items) => items.reduce((s, v) => s + (v ?? 0), 0);

// The next question to ask: the first unanswered item in the learned order.
export function nextItem(thi, items) {
  return thi.order.find((i) => items[i] == null) ?? null;
}

// Mean and SD of the sum of the unanswered items, given the answered ones.
export function remaining(thi, items) {
  const asked = answered(items);
  const rest = items.flatMap((v, i) => (v == null ? [i] : []));
  if (!rest.length) return { mean: 0, sd: 0, max: 0 };
  const { mean: mu, cov } = thi;
  const muRest = rest.reduce((s, i) => s + mu[i], 0);
  const varRest = rest.reduce((s, i) => s + rest.reduce((t, j) => t + cov[i][j], 0), 0);
  const scale = thi.sd_scale[asked.length] ?? 1;
  if (!asked.length) return { mean: muRest, sd: Math.sqrt(varRest) * scale, max: 4 * rest.length };
  const A = asked.map((i) => asked.map((j) => cov[i][j]));
  const u = asked.map((i) => rest.reduce((s, j) => s + cov[i][j], 0));
  const z = solveSpd(A, u);
  const mean = muRest + asked.reduce((s, i, k) => s + (items[i] - mu[i]) * z[k], 0);
  const variance = varRest - u.reduce((s, v, k) => s + v * z[k], 0);
  return { mean, sd: Math.sqrt(Math.max(variance, 0)) * scale, max: 4 * rest.length };
}

// Chance of each answer to item `i`, given the answers so far (its conditional normal, cut at 1 and 3 points).
export function itemChances(thi, items, i) {
  const asked = answered(items);
  const { mean: mu, cov } = thi;
  let m = mu[i];
  let v = cov[i][i];
  if (asked.length) {
    const A = asked.map((a) => asked.map((b) => cov[a][b]));
    const u = asked.map((a) => cov[a][i]);
    const z = solveSpd(A, u);
    m += asked.reduce((s, a, k) => s + (items[a] - mu[a]) * z[k], 0);
    v -= u.reduce((s, x, k) => s + x * z[k], 0);
  }
  const sd = Math.sqrt(Math.max(v, 1e-6));
  const p0 = normCdf((1 - m) / sd);
  const p4 = 1 - normCdf((3 - m) / sd);
  return { 0: p0, 2: Math.max(0, 1 - p0 - p4), 4: p4 };
}

// Possible totals as weighted nodes: the known part plus quantiles of the remaining part (a normal cut to its range).
export function totalNodes(thi, items, count = 20) {
  const known = partialSum(items);
  const { mean, sd, max } = remaining(thi, items);
  if (max === 0 || sd < 1e-9) return [{ v: known + Math.min(max, Math.max(0, mean)), w: 1 }];
  const a = normCdf((0 - mean) / sd);
  const b = normCdf((max - mean) / sd);
  return Array.from({ length: count }, (_, k) => {
    const q = a + ((k + 0.5) / count) * (b - a);
    return { v: known + Math.min(max, Math.max(0, mean + sd * normInv(q))), w: 1 / count };
  });
}

// Expected total and an 80% range, for showing progress ("so far 24; probably about 48, between 40 and 56").
export function estimate(thi, items) {
  const known = partialSum(items);
  const { mean, sd, max } = remaining(thi, items);
  const clamp = (v) => Math.min(max, Math.max(0, v));
  return { known, answered: answered(items).length, mean: known + clamp(mean), lo: known + clamp(mean - 1.2816 * sd), hi: known + clamp(mean + 1.2816 * sd) };
}

// Handicap grades for a total (McCombe et al. 2001).
export const GRADES = [
  { max: 16, label: "Slight" }, { max: 36, label: "Mild" }, { max: 56, label: "Moderate" }, { max: 76, label: "Severe" }, { max: 100, label: "Catastrophic" },
];
export const grade = (total) => GRADES.find((g) => total <= g.max) ?? GRADES.at(-1);
