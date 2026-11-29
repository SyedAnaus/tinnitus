// Audio output with hard safety limits.
//
// Levels use the app's own scale. During the hearing test's set-up the user sets their computer volume
// so that level 60 sounds like normal conversation; after that, level is roughly dB SPL. Nothing can
// play above MAX_LEVEL, and level 90 is the loudest the sound card can make at that volume.

export const FULL_SCALE = 90;
export const MAX_LEVEL = 85;

// Approximate sound level of a just-audible tone for typical young ears through headphones
// (reference equivalent threshold levels for supra-aural earphones). Converts dB HL to the app scale.
const RETSPL = [[250, 25.5], [500, 11.5], [1000, 7], [2000, 9], [3000, 10], [4000, 9.5], [6000, 15.5], [8000, 13], [12000, 20]];

let ctx = null;
let master = null;
const playing = new Set();

export function context() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: "interactive" });
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  return ctx;
}

// Must be called from a click or key press the first time (browser autoplay rules).
export async function ready() {
  const c = context();
  if (c.state !== "running") await c.resume();
  return c;
}

export function output() {
  context();
  return master;
}

export function levelToGain(level) {
  return 10 ** ((Math.min(level, MAX_LEVEL) - FULL_SCALE) / 20);
}

export function retspl(hz) {
  const x = Math.log2(hz);
  if (hz <= RETSPL[0][0]) return RETSPL[0][1];
  for (let i = 1; i < RETSPL.length; i++) {
    const [f1, v1] = RETSPL[i];
    if (hz <= f1) {
      const [f0, v0] = RETSPL[i - 1];
      return v0 + ((v1 - v0) * (x - Math.log2(f0))) / (Math.log2(f1) - Math.log2(f0));
    }
  }
  return RETSPL.at(-1)[1];
}

export const hlToLevel = (hl, hz) => hl + retspl(hz);
export const levelToHl = (level, hz) => level - retspl(hz);

function earNode(c, ear) {
  if (ear === "both") return null;
  const p = c.createStereoPanner();
  p.pan.value = ear === "left" ? -1 : 1;
  return p;
}

function track(node) {
  playing.add(node);
  node.addEventListener("ended", () => playing.delete(node));
  return node;
}

export function stopAll() {
  for (const n of playing) {
    try {
      n.stop();
    } catch {
      // already stopped
    }
  }
  playing.clear();
}

// A pure tone (optionally pulsed). Returns the context times it starts and ends.
export function playTone({ hz, level, start, duration = 0.2, pulses = 1, gap = 0.15, ear = "both", ramp = 0.02 }) {
  const c = context();
  const t0 = start ?? c.currentTime + 0.05;
  const osc = c.createOscillator();
  osc.frequency.value = hz;
  const g = c.createGain();
  g.gain.value = 0;
  const amp = levelToGain(level);
  for (let i = 0; i < pulses; i++) {
    const s = t0 + i * (duration + gap);
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(amp, s + ramp);
    g.gain.setValueAtTime(amp, s + duration - ramp);
    g.gain.linearRampToValueAtTime(0, s + duration);
  }
  const pan = earNode(c, ear);
  osc.connect(g);
  (pan ? g.connect(pan) : g).connect(master);
  const end = t0 + pulses * duration + (pulses - 1) * gap;
  osc.start(t0);
  osc.stop(end + 0.05);
  track(osc);
  return { start: t0, end };
}

// A narrow band of noise (one third of an octave) around hz, for matching hissing tinnitus.
export function playNoiseBand({ hz, level, start, duration = 1, ear = "both" }) {
  const c = context();
  const t0 = start ?? c.currentTime + 0.05;
  const length = Math.ceil(c.sampleRate * (duration + 0.1));
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buffer;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = hz;
  bp.Q.value = 4.3;
  const g = c.createGain();
  // Scale so the band has the same RMS as a tone at this level. Uniform noise has power 1/3, and a
  // two-pole band-pass passes a noise bandwidth of (pi/2)(hz/Q) out of sampleRate/2.
  const bandRms = Math.sqrt(((1 / 3) * Math.PI * (hz / bp.Q.value)) / c.sampleRate);
  const amp = (levelToGain(level) * Math.SQRT1_2) / bandRms;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + 0.03);
  g.gain.setValueAtTime(amp, t0 + duration - 0.03);
  g.gain.linearRampToValueAtTime(0, t0 + duration);
  const pan = earNode(c, ear);
  src.connect(bp).connect(g);
  (pan ? g.connect(pan) : g).connect(master);
  src.start(t0);
  src.stop(t0 + duration + 0.05);
  track(src);
  return { start: t0, end: t0 + duration };
}

function peakOf(buffer) {
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    for (const v of buffer.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
  }
  return peak || 1;
}

// Loop a prepared AudioBuffer with fade in/out. Returns controls.
// The gain is also capped so the loudest sample never goes past full scale (no clipping).
export function playLoop(buffer, { level, fadeIn = 1.5 }) {
  const c = context();
  const limit = 0.98 / peakOf(buffer);
  const gainFor = (l) => Math.min(levelToGain(l), limit);
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const g = c.createGain();
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.linearRampToValueAtTime(gainFor(level), c.currentTime + fadeIn);
  src.connect(g).connect(master);
  src.start();
  track(src);
  return {
    setLevel(l) {
      g.gain.setTargetAtTime(gainFor(l), c.currentTime, 0.1);
    },
    stop(fadeOut = 1) {
      const t = c.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + fadeOut);
      src.stop(t + fadeOut + 0.05);
    },
  };
}
