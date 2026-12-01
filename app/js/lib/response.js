// NOVA-T's prediction: will sound therapy help? From four readily obtainable characteristics (age, which ear, how long,
// THI score), using the reduced model fitted by analysis/treatment_response.py (app/models/response.json).
//
// The prediction comes from an ensemble: many versions of the model, each trained on a resampled set of the study's
// patients. Their spread is the model's uncertainty. A verdict needs at least 90% of the versions on the same side
// of 50%; otherwise the honest answer is "can't tell".
// Answers not given yet are filled in with what the study's patients looked like, so the prediction is fair at
// every step of the interview and its range shows what the missing answers could still change.

import { percentile, sigmoid } from "./stats.js";

export const SIDES = ["left", "right", "both"];
export const DURATIONS = ["lt1m", "1to3m", "gt3m"];

// One column per number the model uses, named as in response.json "columns": a number ("age", "thi") or an option
// indicator ("side=right" is 1 when side is "right"). Reading the names keeps Python and JavaScript in step.
export function column(name, input) {
  const [id, option] = name.split("=");
  if (option == null) return Number(input[id]);
  return input[id] === option ? 1 : 0;
}

export const encode = (columns, input) => columns.map((name) => column(name, input));

// The part of each version's logit that comes from one input, for one possible value of it.
function contribution(columns, coefs, id, value) {
  let z = 0;
  columns.forEach((name, j) => {
    if (name.split("=")[0] === id) z += coefs[j] * column(name, { [id]: value });
  });
  return z;
}

// The final ensemble (all patients), or the ensemble that never trained on a given patient's fold (for replays).
export function ensembleOf(model, fold = null) {
  return fold == null ? model.ensemble : model.folds[fold];
}

const needed = (agree, n) => Math.ceil(agree * n - 1e-9);

export function verdictOf(votes, n, agree) {
  const need = needed(agree, n);
  if (votes >= need) return "likely";
  if (n - votes >= need) return "unlikely";
  return "uncertain";
}

// Every version's probability for one complete set of answers, and what they add up to.
export function predictKnown(ens, x, agree) {
  const probs = ens.intercepts.map((a, b) => sigmoid(a + ens.coefs[b].reduce((s, c, j) => s + c * x[j], 0)));
  const sorted = [...probs].sort((p, q) => p - q);
  const votes = probs.filter((p) => p >= 0.5).length;
  return {
    mean: probs.reduce((s, p) => s + p, 0) / probs.length,
    lo: percentile(sorted, 10),
    hi: percentile(sorted, 90),
    vote: votes / probs.length,
    verdict: verdictOf(votes, probs.length, agree),
  };
}

// Prediction when some answers are still unknown. `nodes` lists the possible values of each input with weights
// summing to 1: { age: [{ v, w }], thi: [{ v, w }], side: [{ v, w }], duration: [{ v, w }] } (a known answer has one node).
// Returns the average probability, a 10-90% range, and how likely each final verdict is.
// With { votesOnly: true } only the verdict chances are worked out (faster; used when choosing the next question).
export function predictNodes(ens, nodes, agree, { columns, votesOnly = false }) {
  const n = ens.intercepts.length;
  const need = needed(agree, n);
  const per = (id) => nodes[id].map((node) => ens.coefs.map((c) => contribution(columns, c, id, node.v)));
  const ageC = per("age");
  const thiC = per("thi");
  const sideC = per("side");
  const durC = per("duration");
  const single = [nodes.age, nodes.thi, nodes.side, nodes.duration].every((l) => l.length === 1);
  const hist = new Float64Array(400);
  const probs = single ? [] : null;
  const verdict = { likely: 0, uncertain: 0, unlikely: 0 };
  let mean = 0;
  for (let i = 0; i < nodes.age.length; i++) {
    for (let l = 0; l < nodes.thi.length; l++) {
      for (let j = 0; j < nodes.side.length; j++) {
        for (let k = 0; k < nodes.duration.length; k++) {
          const w = nodes.age[i].w * nodes.thi[l].w * nodes.side[j].w * nodes.duration[k].w;
          if (w <= 0) continue;
          let votes = 0;
          let sum = 0;
          for (let b = 0; b < n; b++) {
            const z = ens.intercepts[b] + ageC[i][b] + thiC[l][b] + sideC[j][b] + durC[k][b];
            if (votesOnly) {
              if (z >= 0) votes++;
              continue;
            }
            const p = sigmoid(z);
            sum += p;
            if (p >= 0.5) votes++;
            if (single) probs.push(p);
            else hist[Math.min(399, Math.floor(p * 400))] += w / n;
          }
          mean += (w * sum) / n;
          verdict[votes >= need ? "likely" : n - votes >= need ? "unlikely" : "uncertain"] += w;
        }
      }
    }
  }
  if (votesOnly) {
    const leading = Object.entries(verdict).sort((a, b) => b[1] - a[1])[0][0];
    return { verdicts: verdict, leading, settled: verdict[leading] };
  }
  let lo;
  let hi;
  if (single) {
    probs.sort((p, q) => p - q);
    lo = percentile(probs, 10);
    hi = percentile(probs, 90);
  } else {
    [lo, hi] = [0.1, 0.9].map((q) => {
      let acc = 0;
      for (let i = 0; i < hist.length; i++) {
        acc += hist[i];
        if (acc >= q - 1e-12) return (i + 0.5) / hist.length;
      }
      return 1;
    });
  }
  const leading = Object.entries(verdict).sort((a, b) => b[1] - a[1])[0][0];
  return { mean, lo, hi, verdicts: verdict, leading, settled: verdict[leading] };
}

// Nodes for an input that hasn't been answered: the study patients' own values (ages and THI by quantile).
export function populationNodes(model, id, count = 10) {
  const pop = model.population;
  if (id === "side" || id === "duration") {
    return Object.entries(pop[id]).filter(([, w]) => w > 0).map(([v, w]) => ({ v, w }));
  }
  const sorted = pop[id];
  return Array.from({ length: count }, (_, i) => ({ v: percentile(sorted, ((i + 0.5) / count) * 100), w: 1 / count }));
}

// Words for the three verdicts, used everywhere so they always match.
export const VERDICTS = {
  likely: { label: "Likely to benefit", short: "Likely", text: "At least 9 in 10 versions of the model expect a meaningful improvement." },
  unlikely: { label: "Unlikely to benefit", short: "Unlikely", text: "At least 9 in 10 versions of the model expect little or no improvement." },
  uncertain: { label: "Can't tell", short: "Can't tell", text: "The versions of the model disagree, so NOVA-T doesn't pick a side." },
};

// The prediction for one set of answers, known or not, with the model's settings filled in.
export const predictFor = (model, ens, nodes, options = {}) => predictNodes(ens, nodes, model.agree, { columns: model.columns, ...options });

// Is an age outside the range the model learned from?
export const outOfRange = (model, age) => age != null && (age < model.population.age_range[0] || age > model.population.age_range[1]);
