// Tinnitus types: the latent class model fitted by analysis/tinnitus_types.py (app/models/types.json).
// Each type has its own probabilities for every answer. Bayes' rule turns a person's answers into a probability
// for each type, and the next question is the one expected to reduce the uncertainty the most.

export function indicator(model, id) {
  return model.indicators.find((i) => i.id === id);
}

export function ageBand(model, age) {
  const a = Number(age);
  const bands = model.age_bands;
  if (a < bands[0].min) return bands[0].id;
  return (bands.find((b) => a >= b.min && a < b.max) ?? bands.at(-1)).id;
}

// A follow-up applies only when its parent question was answered with something other than the skip value.
export function applies(model, answers, ind) {
  if (!ind.if) return true;
  const parent = answers[ind.if.question];
  return parent != null && parent !== "unsure" && parent !== ind.if.not;
}

// Option index for every indicator with a usable answer. "unsure" and missing answers carry no information.
export function observations(model, { age, answers = {}, measured = {} }) {
  const obs = {};
  for (const ind of model.indicators) {
    let value;
    if (ind.id === "age_band") value = age == null || age === "" ? undefined : ageBand(model, age);
    else value = ind.kind === "measured" ? measured[ind.id] : answers[ind.id];
    const k = ind.options.indexOf(value);
    if (k >= 0 && applies(model, answers, ind)) obs[ind.id] = k;
  }
  return obs;
}

export function posterior(model, obs) {
  const logp = model.prior.map(Math.log);
  for (const [id, k] of Object.entries(obs)) {
    model.theta[id].forEach((row, t) => (logp[t] += Math.log(row[k])));
  }
  const max = Math.max(...logp);
  const p = logp.map((v) => Math.exp(v - max));
  const total = p.reduce((a, b) => a + b, 0);
  return p.map((v) => v / total);
}

export function entropy(p) {
  return -p.reduce((sum, v) => (v > 1e-15 ? sum + v * Math.log2(v) : sum), 0);
}

// Probability of each answer to a question, given the current belief about the type.
export function predictive(model, p, id) {
  const theta = model.theta[id];
  return theta[0].map((_, a) => p.reduce((sum, pt, t) => sum + pt * theta[t][a], 0));
}

// Expected drop in uncertainty about the type, in bits, from asking question `id`.
export function infoGain(model, p, id) {
  const theta = model.theta[id];
  let after = 0;
  predictive(model, p, id).forEach((w, a) => {
    const q = p.map((pt, t) => pt * theta[t][a]);
    const total = q.reduce((x, y) => x + y, 0);
    after += w * entropy(q.map((v) => v / total));
  });
  return entropy(p) - after;
}

export const questionIds = (model) => model.indicators.filter((i) => i.kind === "question").map((i) => i.id);

// Questions still worth asking: not asked yet, and (for follow-ups) the parent's answer makes them apply.
export function candidates(model, answers) {
  return model.indicators.filter((i) => i.kind === "question" && !(i.id in answers) && applies(model, answers, i)).map((i) => i.id);
}

// The adaptive step: the question with the highest expected information gain (ties go to the earlier question).
export function bestQuestion(model, p, answers) {
  let best = null;
  const gains = {};
  for (const id of candidates(model, answers)) {
    gains[id] = infoGain(model, p, id);
    if (!best || gains[id] > best.gain) best = { id, gain: gains[id] };
  }
  return { best, gains };
}

// Stop when the model is sure enough of the type, or when no question would tell it much more.
export function stopReason(model, p, best) {
  if (Math.max(...p) >= model.rule.sure) return "sure";
  if (!best) return "exhausted";
  if (best.gain < model.rule.min_gain) return "no-gain";
  return null;
}

// The whole adaptive interview for someone whose answers are known in advance (the replay demo and the tests).
// Mirrors interview() + stop_index() in analysis/tinnitus_types.py: age and sex first, then adaptive questions.
export function simulateInterview(model, { age, answers }) {
  const asked = { sex: answers.sex ?? "unsure" };
  const order = ["sex"];
  for (;;) {
    const p = posterior(model, observations(model, { age, answers: asked }));
    const { best } = bestQuestion(model, p, asked);
    const reason = stopReason(model, p, best);
    if (reason) return { order, answers: asked, posterior: p, reason };
    asked[best.id] = answers[best.id] ?? "unsure";
    order.push(best.id);
  }
}

// Which two types the question separates best, for the "why this question?" explanation.
export function explainQuestion(model, p, id) {
  const ranked = p.map((v, t) => [v, t]).sort((x, y) => y[0] - x[0]).map(([, t]) => t);
  const [a, b] = ranked;
  const theta = model.theta[id];
  let option = 0;
  let gap = -1;
  theta[a].forEach((v, k) => {
    if (Math.abs(v - theta[b][k]) > gap) {
      gap = Math.abs(v - theta[b][k]);
      option = k;
    }
  });
  return { a, b, option: indicator(model, id).options[option], pa: theta[a][option], pb: theta[b][option] };
}

// Expected audiogram: a mixture of the types' average audiograms, weighted by how likely each type is.
export function predictedAudiogram(model, p) {
  const { freqs } = model.types[0].audiogram;
  return freqs.map((frequency, i) => {
    const mean = model.types.reduce((s, t, k) => s + p[k] * t.audiogram.mean[i], 0);
    const second = model.types.reduce((s, t, k) => s + p[k] * (t.audiogram.sd[i] ** 2 + t.audiogram.mean[i] ** 2), 0);
    const sd = Math.sqrt(Math.max(0, second - mean ** 2));
    return { frequency, mean, sd };
  });
}

const FREQS = [500, 1000, 2000, 3000, 4000, 6000, 8000];
const avg = (values) => values.reduce((a, b) => a + b, 0) / values.length;

function noiseNotch(t) {
  const at = (f) => t[FREQS.indexOf(f)];
  const low = Math.min(at(1000), at(2000));
  return [[3000, [6000, 8000]], [4000, [6000, 8000]], [6000, [8000]]].some(([f, above]) =>
    at(f) - low >= 10 && at(f) - Math.min(...above.map(at)) >= 10);
}

// The measured hearing pattern, as the categories the types model uses (same rules as nhanes.audiometric_indicators).
// ears: { R: [7 thresholds], L: [7 thresholds] } or { both: [7 thresholds] }, in dB HL at FREQS.
export function measuredIndicators(ears) {
  const sides = ["R", "L"].filter((e) => ears[e]).map((e) => ears[e]);
  const list = sides.length ? sides : [ears.both];
  const speech = list.map((t) => avg([0, 1, 2, 4].map((i) => t[i])));
  const high = list.map((t) => avg([3, 4, 5].map((i) => t[i])));
  const better = Math.min(...speech);
  const worse = Math.max(...high);
  const out = {
    hl_grade: better < 20 ? "normal" : better < 35 ? "mild" : "moderate+",
    hf_grade: worse < 25 ? "normal" : worse < 45 ? "mild" : "marked",
    notch: list.some(noiseNotch) ? "yes" : "no",
  };
  if (sides.length === 2) out.asym = Math.abs(speech[0] - speech[1]) >= 15 ? "yes" : "no";
  return out;
}

// Experiment 1's hearing-loss model for someone who hasn't answered every question: each unanswered question is
// filled in with the answers people of each type give (probit approximation; see LossModel in tinnitus_types.py).
export function lossProbability(model, triage, targetId, { age, answers }) {
  const target = triage.targets[targetId];
  const w = {};
  triage.features.forEach((f, j) => {
    if (f.kind === "option") (w[f.question] ??= {})[f.option] = target.coefficients[j];
  });
  const a = Math.min(Math.max(Number(age), 20), 80);
  let base = target.intercept + w.tinnitus.yes;
  triage.features.forEach((f, j) => {
    if (f.kind === "age") base += target.coefficients[j] * (a / 10);
    if (f.kind === "hinge") base += target.coefficients[j] * (Math.max(0, a - f.knot) / 10);
  });
  const p = posterior(model, observations(model, { age, answers }));
  const K = p.length;
  const mean = new Array(K).fill(base);
  const variance = new Array(K).fill(0);
  const known = (id) => (answers[id] != null && answers[id] !== "unsure" ? answers[id] : null);
  const weights = (id) => indicator(model, id).options.map((o) => w[id]?.[o] ?? 0);

  for (const id of Object.keys(w)) {
    if (["tinnitus", "work_noise_years", "work_very_loud"].includes(id)) continue;
    if (known(id) != null) {
      for (let t = 0; t < K; t++) mean[t] += w[id][known(id)] ?? 0;
      continue;
    }
    const ws = weights(id);
    model.theta[id].forEach((row, t) => {
      const m = row.reduce((s, v, k) => s + v * ws[k], 0);
      mean[t] += m;
      variance[t] += row.reduce((s, v, k) => s + v * ws[k] ** 2, 0) - m ** 2;
    });
  }
  // "Very loud" work is only asked about when there was loud work, so the two are handled together.
  const yearsOptions = indicator(model, "work_noise_years").options;
  const wy = weights("work_noise_years");
  const wv = weights("work_very_loud");
  const years = known("work_noise_years");
  for (let t = 0; t < K; t++) {
    const tv = model.theta.work_very_loud[t];
    const mv = tv.reduce((s, v, k) => s + v * wv[k], 0);
    const sv = tv.reduce((s, v, k) => s + v * wv[k] ** 2, 0);
    if (years != null) {
      mean[t] += w.work_noise_years[years] ?? 0;
      if (known("work_very_loud") != null && years !== "none") mean[t] += w.work_very_loud[known("work_very_loud")] ?? 0;
      else if (years !== "none") {
        mean[t] += mv;
        variance[t] += sv - mv ** 2;
      }
    } else {
      const ty = model.theta.work_noise_years[t];
      let m = 0;
      let sq = 0;
      ty.forEach((v, k) => {
        const loud = yearsOptions[k] !== "none" ? 1 : 0;
        m += v * (wy[k] + loud * mv);
        sq += v * (wy[k] ** 2 + loud * (2 * wy[k] * mv + sv));
      });
      mean[t] += m;
      variance[t] += sq - m ** 2;
    }
  }
  return p.reduce((sum, pt, t) => sum + pt / (1 + Math.exp(-mean[t] / Math.sqrt(1 + (Math.PI * variance[t]) / 8))), 0);
}

// Confidence level for a hearing-loss probability, using the ranges Experiment 1 checked against real outcomes.
export function lossLevel(triage, targetId, probability) {
  const levels = triage.targets[targetId].levels;
  return levels.find((l) => probability >= l.min && probability < l.max) ?? levels.at(-1);
}
