// Thompson sampling: learn which relief sound helps this person most.
//
// For each sound the app keeps a bell-curve belief about how much relief it gives
// (tinnitus rating before a session minus the rating after). Each time, it draws one guess from
// every belief and plays the sound with the highest guess. Sounds it knows little about have wide
// beliefs, so they still get tried; once a sound clearly helps most, it wins almost every draw.
// The state is plain JSON so it can be saved in the browser.

import { normal } from "./rng.js";

export function createBandit(armIds, { priorMean = 0, priorSd = 1, noiseSd = 1.5 } = {}) {
  return {
    priorMean,
    priorSd,
    noiseSd,
    arms: Object.fromEntries(armIds.map((id) => [id, { n: 0, sum: 0 }])),
  };
}

// Belief about one sound's average relief (normal prior, normal ratings with known spread).
export function posterior(bandit, armId) {
  const arm = bandit.arms[armId] ?? { n: 0, sum: 0 };
  const precision = 1 / bandit.priorSd ** 2 + arm.n / bandit.noiseSd ** 2;
  const mean = (bandit.priorMean / bandit.priorSd ** 2 + arm.sum / bandit.noiseSd ** 2) / precision;
  return { mean, sd: Math.sqrt(1 / precision), n: arm.n };
}

export function choose(bandit, random = Math.random, available = Object.keys(bandit.arms)) {
  let best = null;
  for (const id of available) {
    const { mean, sd } = posterior(bandit, id);
    const draw = mean + sd * normal(random);
    if (!best || draw > best.draw) best = { id, draw };
  }
  return best.id;
}

export function update(bandit, armId, relief) {
  const arm = bandit.arms[armId] ?? { n: 0, sum: 0 };
  return { ...bandit, arms: { ...bandit.arms, [armId]: { n: arm.n + 1, sum: arm.sum + relief } } };
}

// Probability that each sound is truly this person's best, estimated by repeated draws.
export function chanceBest(bandit, random = Math.random, draws = 2000, available = Object.keys(bandit.arms)) {
  const wins = Object.fromEntries(available.map((id) => [id, 0]));
  for (let i = 0; i < draws; i++) wins[choose(bandit, random, available)]++;
  return Object.fromEntries(available.map((id) => [id, wins[id] / draws]));
}
