// Bayesian adaptive hearing test (pure logic; app/js/pages/measure.js plays the tones).
//
// The unknown threshold at each test frequency is a probability distribution over a grid of levels
// (dB HL). Neighbouring frequencies are linked by a prior learned from 18,000 NHANES audiograms
// (thresholds rarely jump far between neighbouring frequencies), so every response also tells the
// test something about the frequencies next to it. Exact beliefs come from belief propagation along
// the chain of frequencies. After each response the test plays the tone it expects to learn the most
// from (maximum expected information gain), and it stops once every threshold is pinned down.

export const FREQUENCIES = [500, 1000, 2000, 3000, 4000, 6000, 8000];

export const DEFAULTS = {
  gridMin: -10, gridMax: 100, gridStep: 1, // possible thresholds (dB HL)
  levelMin: -10, levelMax: 65, levelStep: 2, // levels the test may play (dB HL)
  slope: 2.5, // spread of the psychometric function (dB)
  guess: 0.03, // chance of "heard" without hearing anything
  lapse: 0.03, // chance of missing a clearly audible tone
  extraSd: 5, // extra frequency-to-frequency uncertainty for uncalibrated headphones (dB)
  anchorFrequency: 1000, anchorMean: 20, anchorSd: 25, // broad starting belief at 1 kHz
  targetSd: 3.5, minTrials: 12, maxTrials: 60,
};

// Probability that a listener with this threshold reports hearing a tone at this level.
export function pHeard(level, threshold, o = DEFAULTS) {
  return o.guess + (1 - o.guess - o.lapse) / (1 + Math.exp(-(level - threshold) / o.slope));
}

export function ageBand(prior, age) {
  const bands = prior.age_bands;
  return bands.find((b) => age >= b.min_age && age <= b.max_age) ?? (age < bands[0].min_age ? bands[0] : bands.at(-1));
}

export function createHearingTest(prior, age = 45, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const grid = [];
  for (let v = o.gridMin; v <= o.gridMax + 1e-9; v += o.gridStep) grid.push(v);
  const steps = ageBand(prior, age).steps.map((s) => ({ mean: s.mean, sd: Math.hypot(s.sd, o.extraSd) }));
  return {
    options: o,
    grid,
    kernels: steps.map((s) => transitionKernel(grid, s)),
    logEvidence: FREQUENCIES.map(() => new Float64Array(grid.length)),
    trials: [],
  };
}

export function record(test, frequency, level, heard) {
  const i = FREQUENCIES.indexOf(frequency);
  if (i < 0) throw new Error(`Not a test frequency: ${frequency}`);
  const le = test.logEvidence[i];
  test.grid.forEach((t, k) => {
    const p = pHeard(level, t, test.options);
    le[k] += Math.log(heard ? p : 1 - p);
  });
  test.trials.push({ frequency, level, heard });
}

// Belief about the threshold at every frequency, given all responses so far.
export function posteriors(test) {
  const { grid, kernels, options: o } = test;
  const n = FREQUENCIES.length;
  const anchor = FREQUENCIES.indexOf(o.anchorFrequency);
  const local = test.logEvidence.map((le, i) => {
    let max = -Infinity;
    for (const v of le) max = Math.max(max, v);
    return normalize(grid.map((t, k) => Math.exp(le[k] - max) * (i === anchor ? gauss(t, o.anchorMean, o.anchorSd) : 1)));
  });
  // Messages passed along the chain 500 Hz -> 8 kHz and back.
  const fromLeft = [ones(grid.length)];
  for (let i = 0; i < n - 1; i++) fromLeft.push(normalize(pass(times(local[i], fromLeft[i]), kernels[i], true)));
  const fromRight = new Array(n);
  fromRight[n - 1] = ones(grid.length);
  for (let i = n - 1; i > 0; i--) fromRight[i - 1] = normalize(pass(times(local[i], fromRight[i]), kernels[i - 1], false));
  return local.map((l, i) => normalize(times(times(l, fromLeft[i]), fromRight[i])));
}

export function summarize(test, post = posteriors(test)) {
  const { grid, options: o } = test;
  return FREQUENCIES.map((frequency, i) => {
    const p = post[i];
    let mean = 0;
    p.forEach((w, k) => (mean += w * grid[k]));
    let variance = 0;
    let beyond = 0;
    p.forEach((w, k) => {
      variance += w * (grid[k] - mean) ** 2;
      if (grid[k] > o.levelMax) beyond += w;
    });
    return {
      frequency,
      mean,
      sd: Math.sqrt(variance),
      lo: quantile(p, grid, 0.025),
      hi: quantile(p, grid, 0.975),
      beyondRange: beyond,
      tones: test.trials.filter((t) => t.frequency === frequency).length,
    };
  });
}

// The tone (frequency and level) with the highest expected information gain.
export function nextTone(test, post = posteriors(test)) {
  const { grid, options: o } = test;
  let best = null;
  post.forEach((p, i) => {
    const h = entropy(p);
    for (let level = o.levelMin; level <= o.levelMax + 1e-9; level += o.levelStep) {
      const yes = new Float64Array(p.length);
      const no = new Float64Array(p.length);
      let pYes = 0;
      for (let k = 0; k < p.length; k++) {
        const q = pHeard(level, grid[k], o);
        yes[k] = p[k] * q;
        no[k] = p[k] * (1 - q);
        pYes += yes[k];
      }
      const gain = h - pYes * entropy(scale(yes, 1 / pYes)) - (1 - pYes) * entropy(scale(no, 1 / (1 - pYes)));
      if (!best || gain > best.gain + 1e-12) best = { frequency: FREQUENCIES[i], level, gain };
    }
  });
  return best;
}

export function isDone(test, summary = summarize(test)) {
  const { trials, options: o } = test;
  if (trials.length >= o.maxTrials) return true;
  if (trials.length < o.minTrials) return false;
  return summary.every((s) => s.sd <= o.targetSd || s.beyondRange >= 0.9);
}

// Estimated threshold at any frequency, interpolating posterior means on a log-frequency scale.
export function thresholdAt(summary, hz) {
  const pts = summary.map((s) => [Math.log2(s.frequency), s.mean]);
  const x = Math.log2(hz);
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts.at(-1)[0]) return pts.at(-1)[1];
  const i = pts.findIndex(([px]) => px >= x);
  const [x0, y0] = pts[i - 1];
  const [x1, y1] = pts[i];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

function transitionKernel(grid, { mean, sd }) {
  const k = grid.length;
  const m = new Float64Array(k * k);
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) m[a * k + b] = gauss(grid[b] - grid[a], mean, sd);
  return m;
}

// forward: out[b] = sum_a v[a] K[a][b]; backward: out[a] = sum_b v[b] K[a][b]
function pass(v, kernel, forward) {
  const k = v.length;
  const out = new Float64Array(k);
  for (let a = 0; a < k; a++) {
    for (let b = 0; b < k; b++) {
      if (forward) out[b] += v[a] * kernel[a * k + b];
      else out[a] += v[b] * kernel[a * k + b];
    }
  }
  return out;
}

function gauss(x, mean, sd) {
  return Math.exp(-0.5 * ((x - mean) / sd) ** 2);
}

function ones(k) {
  return new Float64Array(k).fill(1);
}

function times(a, b) {
  return a.map((v, i) => v * b[i]);
}

function scale(a, s) {
  return a.map((v) => v * s);
}

function normalize(a) {
  let sum = 0;
  for (const v of a) sum += v;
  return Float64Array.from(a, (v) => v / sum);
}

function entropy(p) {
  let h = 0;
  for (const v of p) if (v > 1e-300) h -= v * Math.log2(v);
  return h;
}

function quantile(p, grid, q) {
  let c = 0;
  for (let k = 0; k < p.length; k++) {
    c += p[k];
    if (c >= q) return grid[k];
  }
  return grid.at(-1);
}
