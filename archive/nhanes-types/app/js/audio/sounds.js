// Relief sounds, generated in the browser (no downloads, no copyright issues).
// Each loops seamlessly: sounds are built over exactly 2^20 samples, and "notched" versions remove a
// one-octave band around the person's tinnitus pitch in the frequency domain, which is the idea behind
// tailor-made notched music.

import { fft, notchGain } from "../lib/fft.js";
import { mulberry32, normal } from "../lib/rng.js";

const N = 1 << 20;

export const SOUNDS = [
  { id: "pink", name: "Pink noise", needsPitch: false, text: "A soft, even 'shhh' across all pitches." },
  { id: "notched_noise", name: "Notched noise", needsPitch: true, text: "Pink noise with your tinnitus pitch region (one octave) taken out." },
  { id: "rain", name: "Rain", needsPitch: false, text: "Steady rain with gentle drops." },
  { id: "ocean", name: "Ocean waves", needsPitch: false, text: "Slow waves rolling in and out." },
  { id: "notched_music", name: "Notched music", needsPitch: true, text: "Calm music with your tinnitus pitch region taken out. You can use your own music too." },
];

const cache = new Map();
let customMusic = null; // { name, buffer } chosen by the user on the Relief page

export function soundById(id) {
  return SOUNDS.find((x) => x.id === id);
}

export function setCustomMusic(value) {
  customMusic = value;
  for (const key of [...cache.keys()]) if (key.startsWith("notched_music")) cache.delete(key);
}

export function customMusicName() {
  return customMusic?.name ?? null;
}

// Build (or reuse) the AudioBuffer for a sound. "band" is a one-octave noise band around the pitch,
// used for the residual-inhibition test.
export function getSound(id, ctx, pitchHz) {
  const key = `${id}@${Math.round(pitchHz ?? 0)}@${ctx.sampleRate}@${customMusic?.name ?? ""}`;
  if (!cache.has(key)) {
    cache.set(key, new Promise((resolve) => setTimeout(() => resolve(build(id, ctx, pitchHz)), 20)));
  }
  return cache.get(key);
}

function build(id, ctx, pitchHz) {
  const sr = ctx.sampleRate;
  let data;
  if (id === "pink") data = spectralNoise(sr, 1);
  else if (id === "notched_noise") data = spectralNoise(sr, 1, (f) => notchGain(f, pitchHz));
  else if (id === "band") data = spectralNoise(sr, 0, (f) => 1 - notchGain(f, pitchHz));
  else if (id === "rain") data = rain(sr);
  else if (id === "ocean") data = ocean(sr);
  else if (id === "notched_music") {
    data = customMusic ? stftNotch(customMusic.buffer, pitchHz) : filterSpectrum(music(sr), sr, (f) => notchGain(f, pitchHz));
  } else throw new Error(`Unknown sound ${id}`);
  normalizeRms(data, Math.SQRT1_2);
  const buffer = ctx.createBuffer(1, data.length, sr);
  buffer.copyToChannel(Float32Array.from(data), 0);
  return buffer;
}

// Noise with power falling as 1/f^exponent (0 = white, 1 = pink, 2 = brown), shaped by an optional gain(f).
function spectralNoise(sr, exponent, shape = () => 1, seed = 1) {
  const random = mulberry32(seed);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let k = 1; k < N / 2; k++) {
    const f = (k * sr) / N;
    const mag = f < 30 ? 0 : shape(f) / f ** (exponent / 2);
    const phase = 2 * Math.PI * random();
    re[k] = mag * Math.cos(phase);
    im[k] = mag * Math.sin(phase);
    re[N - k] = re[k];
    im[N - k] = -im[k];
  }
  fft(re, im, true);
  return re;
}

function filterSpectrum(x, sr, gain) {
  const re = Float64Array.from(x);
  const im = new Float64Array(N);
  fft(re, im);
  for (let k = 1; k < N / 2; k++) {
    const g = gain((k * sr) / N);
    re[k] *= g; im[k] *= g;
    re[N - k] *= g; im[N - k] *= g;
  }
  re[0] = 0;
  im[0] = 0;
  fft(re, im, true);
  return re;
}

function rain(sr) {
  const random = mulberry32(2);
  const out = spectralNoise(sr, 1, (f) => (f < 400 ? 0.4 : 1), 3);
  normalizeRms(out, 0.25);
  const drops = Math.round((N / sr) * 35);
  for (let d = 0; d < drops; d++) {
    const start = Math.floor(random() * N);
    const amp = 0.15 + 0.6 * random() ** 2;
    const tau = sr * (0.002 + 0.006 * random());
    let prev = 0;
    for (let i = 0; i < tau * 6; i++) {
      const white = normal(random);
      out[(start + i) % N] += amp * (white - prev) * Math.exp(-i / tau); // differencing makes it crisp
      prev = white;
    }
  }
  // Round off the sharpest drops so the sound can be played loud without crackling.
  normalizeRms(out, Math.SQRT1_2);
  for (let i = 0; i < N; i++) out[i] = 3 * Math.tanh(out[i] / 3);
  return out;
}

function ocean(sr) {
  const surf = spectralNoise(sr, 2, () => 1, 4);
  const foam = spectralNoise(sr, 1, (f) => (f > 1500 ? 1 : 0.2), 5);
  normalizeRms(surf, 1);
  normalizeRms(foam, 0.35);
  const period = N / 3; // three waves per loop, so the loop is seamless
  const out = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const swell = (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / period)) ** 1.6;
    out[i] = surf[i] * (0.3 + 0.7 * swell) + foam[i] * swell ** 2;
  }
  return out;
}

const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

function music(sr) {
  const out = new Float64Array(N);
  const random = mulberry32(6);
  const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]]; // Am7 Fmaj7 Cmaj7 G7
  const seg = N / chords.length;
  chords.forEach((chord, i) => chord.forEach((m) => addPad(out, sr, midiHz(m), i * seg, seg * 1.3, 0.1)));
  const scale = [69, 72, 74, 76, 79, 81];
  const beats = 48;
  for (let b = 0; b < beats; b++) {
    if (random() < 0.55) addPluck(out, sr, midiHz(scale[Math.floor(random() * scale.length)]), Math.floor((b * N) / beats), 0.09);
  }
  return out;
}

function addPad(out, sr, f, start, length, amp) {
  for (let i = 0; i < length; i++) {
    const t = i / sr;
    const env = Math.sin((Math.PI * i) / length) ** 2;
    const v = Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(2 * Math.PI * 2.003 * f * t) + 0.2 * Math.sin(2 * Math.PI * 2.997 * f * t);
    out[Math.floor(start + i) % N] += amp * env * v;
  }
}

function addPluck(out, sr, f, start, amp) {
  const length = Math.floor(sr * 1.6);
  for (let i = 0; i < length; i++) {
    const t = i / sr;
    const env = Math.min(1, i / (sr * 0.01)) * Math.exp(-t * 3);
    out[(start + i) % N] += amp * env * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t));
  }
}

// Notch the user's own music with short overlapping FFT frames (works for any length).
function stftNotch(buffer, pitchHz) {
  const sr = buffer.sampleRate;
  const x = new Float64Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < x.length; i++) x[i] += ch[i] / buffer.numberOfChannels;
  }
  const size = 4096;
  const hop = size / 4;
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const gains = Float64Array.from({ length: size / 2 + 1 }, (_, k) => (k === 0 ? 0 : notchGain((k * sr) / size, pitchHz)));
  const out = new Float64Array(x.length + size);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let start = -size; start < x.length; start += hop) {
    for (let i = 0; i < size; i++) {
      const j = start + i;
      re[i] = j >= 0 && j < x.length ? x[j] * window[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= size / 2; k++) {
      re[k] *= gains[k]; im[k] *= gains[k];
      if (k > 0 && k < size / 2) { re[size - k] *= gains[k]; im[size - k] *= gains[k]; }
    }
    fft(re, im, true);
    for (let i = 0; i < size; i++) {
      const j = start + i;
      if (j >= 0) out[j] += re[i] / 2; // Hann windows at 1/4 overlap sum to 2
    }
  }
  return out.subarray(0, x.length);
}

function normalizeRms(x, target) {
  let sum = 0;
  for (const v of x) sum += v * v;
  const rms = Math.sqrt(sum / x.length) || 1;
  const k = target / rms;
  for (let i = 0; i < x.length; i++) x[i] *= k;
}
