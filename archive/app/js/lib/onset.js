// Find when a sound starts in a microphone recording. The Timing Lab records the beep (a high tone)
// and the wristband buzz (a low motor hum) with the same microphone, so both are timed on one clock.

// Biquad filter coefficients (Audio EQ Cookbook): [b0, b1, b2, a1, a2], normalised by a0.
function biquad(type, f0, q, sampleRate) {
  const w = (2 * Math.PI * f0) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  let b;
  if (type === "bandpass") b = [alpha, 0, -alpha];
  else if (type === "highpass") b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  return [b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - alpha) / a0];
}

function filterOnce(x, [b0, b1, b2, a1, a2]) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

// Filter forwards then backwards, so the filter adds no delay (zero phase).
function filtfilt(x, c) {
  return filterOnce(filterOnce(x, c).reverse(), c).reverse();
}

// band: { center, q } for a narrow band around a tone, or { low, high } for a wide band.
export function bandFilter(x, sampleRate, band) {
  if (band.center) return filtfilt(x, biquad("bandpass", band.center, band.q ?? 6, sampleRate));
  const hp = filtfilt(x, biquad("highpass", band.low, Math.SQRT1_2, sampleRate));
  return filtfilt(hp, biquad("lowpass", band.high, Math.SQRT1_2, sampleRate));
}

// Root-mean-square level in short centred windows; value i is centred on sample i * hop.
export function rmsEnvelope(x, sampleRate, windowMs = 1, hopMs = 0.25) {
  const win = Math.max(2, Math.round((sampleRate * windowMs) / 1000));
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const cum = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) cum[i + 1] = cum[i] + x[i] * x[i];
  const n = Math.floor(x.length / hop);
  const values = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i * hop - (win >> 1));
    const hi = Math.min(x.length, lo + win);
    values[i] = Math.sqrt((cum[hi] - cum[lo]) / (hi - lo));
  }
  return { values, hop };
}

// First moment the band's level rises clearly above the background noise and stays there.
// noiseEnd: sample index where the quiet background stretch ends. searchStart: where to start looking.
// relative: also require this fraction of the loudest level found, so a faint leak of one sound into
// the other's band (e.g. motor rattle near 4 kHz) is not mistaken for the real event.
// Returns the onset sample index, or null if nothing clearly rose above the noise.
export function detectOnset(x, sampleRate, band, { noiseEnd, searchStart = noiseEnd, k = 8, minRatio = 4, minRunMs = 1.5, relative = 0 } = {}) {
  const { values, hop } = rmsEnvelope(bandFilter(x, sampleRate, band), sampleRate);
  const noiseFrames = Math.max(1, Math.floor(noiseEnd / hop));
  let mean = 0;
  for (let i = 0; i < noiseFrames; i++) mean += values[i];
  mean /= noiseFrames;
  let variance = 0;
  for (let i = 0; i < noiseFrames; i++) variance += (values[i] - mean) ** 2;
  const sd = Math.sqrt(variance / noiseFrames);
  let peak = 0;
  for (let i = Math.ceil(searchStart / hop); i < values.length; i++) peak = Math.max(peak, values[i]);
  const threshold = Math.max(mean + k * sd, mean * minRatio, relative * peak, 1e-6);
  const minRun = Math.max(1, Math.round((minRunMs * sampleRate) / 1000 / hop));

  let run = 0;
  for (let i = Math.ceil(searchStart / hop); i < values.length; i++) {
    run = values[i] > threshold ? run + 1 : 0;
    if (run === minRun) {
      // Step back to where the level first left the noise (half-way up to the threshold).
      let start = i - minRun + 1;
      const floor = (mean + threshold) / 2;
      while (start > 0 && values[start - 1] > floor) start--;
      return { index: start * hop, threshold, noise: mean };
    }
  }
  return { index: null, threshold, noise: mean };
}
