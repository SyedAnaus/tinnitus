// Experiment 2 measurement: plays a short beep, triggers the wristband, and times both with the
// computer's microphone. Because one microphone hears both, delays inside the microphone cancel out.
//
// Modes:
//   paired    - beep + buzz: lag = buzz onset - beep onset (what bimodal stimulation cares about)
//   audio     - beep only: how long after scheduling the beep reaches the microphone (compare wired vs Bluetooth)
//   vibration - buzz only: checks the beep detector doesn't fire on motor noise (and vice versa)

import { playTone, ready } from "../audio/engine.js";
import { detectOnset } from "../lib/onset.js";
import { buzzAtAudioTime } from "./wristband.js";

export const TONE_HZ = 4000;
const BEFORE = 0.35; // seconds of recording kept before the scheduled beep (background noise)
const AFTER = 0.8; // seconds kept after it

export class TimingLab {
  async start(deviceId) {
    this.ctx = await ready();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    await this.ctx.audioWorklet.addModule(new URL("./recorder-worklet.js", import.meta.url));
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "recorder");
    this.mute = this.ctx.createGain();
    this.mute.gain.value = 0; // keep the recorder running without playing the microphone back
    this.source.connect(this.node).connect(this.mute).connect(this.ctx.destination);
    this.chunks = [];
    this.node.port.onmessage = (e) => {
      this.chunks.push(e.data);
      const keepFrom = e.data.frame - this.ctx.sampleRate * 10;
      while (this.chunks.length && this.chunks[0].frame < keepFrom) this.chunks.shift();
    };
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.node?.disconnect();
    this.mute?.disconnect();
  }

  async trial({ mode, offsetMs = 0, level = 70, buzzMs = 150, strength = 255 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.4 + Math.random() * 0.2;
    if (mode !== "vibration") playTone({ hz: TONE_HZ, level, start: t0, duration: 0.06, ramp: 0.002 });
    if (mode !== "audio") buzzAtAudioTime(ctx, t0, { ms: buzzMs, strength, offsetMs });
    const lastFrame = Math.ceil((t0 + AFTER) * ctx.sampleRate);
    while (!this.chunks.length || this.chunks.at(-1).frame + this.chunks.at(-1).data.length < lastFrame) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const firstFrame = Math.floor((t0 - BEFORE) * ctx.sampleRate);
    const x = this.extract(firstFrame, lastFrame);
    const sr = ctx.sampleRate;
    const noiseEnd = Math.round((BEFORE - 0.1) * sr);
    const opts = { noiseEnd, searchStart: noiseEnd };
    const toMs = (r) => (r.index == null ? null : ((firstFrame + r.index) / sr - t0) * 1000);
    const tone = toMs(detectOnset(x, sr, { center: TONE_HZ, q: 6 }, { ...opts, relative: mode === "vibration" ? 0 : 0.25 }));
    const vib = toMs(detectOnset(x, sr, { low: 80, high: 400 }, { ...opts, relative: mode === "audio" ? 0 : 0.15 }));
    return {
      tone_ms: mode === "vibration" ? null : tone,
      vib_ms: mode === "audio" ? null : vib,
      lag_ms: mode === "paired" && tone != null && vib != null ? vib - tone : null,
      false_tone: mode === "vibration" && tone != null,
      false_vib: mode === "audio" && vib != null,
      output_latency_ms: (ctx.outputLatency || 0) * 1000,
      base_latency_ms: (ctx.baseLatency || 0) * 1000,
      sample_rate: sr,
    };
  }

  extract(from, to) {
    const x = new Float64Array(to - from);
    for (const c of this.chunks) {
      for (let i = 0; i < c.data.length; i++) {
        const j = c.frame + i - from;
        if (j >= 0 && j < x.length) x[j] = c.data[i];
      }
    }
    return x;
  }
}

export const CSV_COLUMNS = ["condition", "mode", "actuator", "trial", "offset_ms", "tone_ms", "vib_ms", "lag_ms", "false_tone", "false_vib",
  "output_latency_ms", "base_latency_ms", "sample_rate", "time"];

export function toCsv(rows) {
  const cell = (v) => (v == null ? "" : typeof v === "number" ? (Number.isInteger(v) ? v : v.toFixed(2)) : `"${String(v).replace(/"/g, '""')}"`);
  return [CSV_COLUMNS.join(","), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(","))].join("\n");
}
