import { playTone, ready, stopAll } from "../audio/engine.js";
import { histogram } from "../charts.js";
import { TimingLab, toCsv } from "../hw/timing-lab.js";
import * as band from "../hw/wristband.js";
import * as store from "../store.js";
import { banner, chip, download, fill, h, hz, slider } from "../ui.js";

const STATUS = { none: "Not connected", serial: "USB wristband connected", phone: "Using phone vibration", simulated: "On-screen simulator" };

export function render(root) {
  const disposers = [];
  const visual = h("div", { class: "band-visual", "aria-hidden": "true" }, "band");
  disposers.push(band.subscribe((type, value) => {
    if (type === "buzz") {
      visual.classList.add("buzz");
      setTimeout(() => visual.classList.remove("buzz"), Math.max(60, value));
    } else fill(connection, ...connectionContent());
  }));

  let strength = 200;
  const connection = h("div", { class: "stack" });
  const connectionContent = () => {
    const mode = band.status();
    return [
      h("div", { class: "row spread" }, h("h2", { style: { margin: 0 } }, "Connect the wristband"),
        chip(STATUS[mode] + (band.details() ? ` · ${band.details().actuator === "lra" ? "LRA haptic driver" : "vibration motor (ERM)"}` : ""), mode === "none" ? "" : "done")),
      h("div", { class: "row" },
        h("button", { class: "btn btn-primary", disabled: !band.serialSupported(), onclick: () => band.connectSerial().catch((e) => alert(`Couldn't connect: ${e.message}`)) }, "Connect USB wristband"),
        band.phoneSupported() ? h("button", { class: "btn", onclick: band.usePhone }, "Use phone vibration") : null,
        h("button", { class: "btn", onclick: band.useSimulated }, "Use on-screen simulator"),
        mode !== "none" ? h("button", { class: "btn", onclick: () => band.disconnect() }, "Disconnect") : null),
      !band.serialSupported() ? h("p", { class: "small muted" }, "USB connection needs Chrome or Edge on a computer.") : null,
      h("div", { class: "row", style: { alignItems: "center", gap: "24px" } }, visual,
        h("div", { class: "stack", style: { flex: "1", minWidth: "220px" } },
          slider({ label: "Strength", min: 60, max: 255, value: strength, onInput: (v) => (strength = v) }),
          h("div", { class: "row" },
            h("button", { class: "btn", disabled: mode === "none", onclick: () => band.buzz(200, strength) }, "Test buzz"),
            mode === "serial" ? h("button", { class: "btn", onclick: async () => {
              const rtt = await band.ping();
              pingOut.textContent = rtt == null ? "No reply: check the firmware is flashed." : `Round trip ${rtt.toFixed(1)} ms`;
            } }, "Ping") : null),
          h("span", { class: "small muted" }, pingOut)))];
  };
  const pingOut = h("span");
  fill(connection, ...connectionContent());

  root.append(
    h("h1", {}, "Wristband"),
    h("p", { class: "lead" }, "Devices like Lenire pair sound with stimulation of a second sense. This experimental part uses gentle vibration on the wrist instead of electrical pulses on the tongue: safe, cheap and easy to build."),
    h("div", { class: "stack" },
      banner("prototype", "Experimental, and not a treatment", "Vibration paired with sound is being studied, but this app hasn't been tested as a treatment. Here we measure whether a laptop can line up sound and vibration precisely (Experiment 2). Build guide: docs/hardware.md."),
      h("section", { class: "card" }, connection),
      pairedCard(() => strength, disposers),
      timingCard(disposers)));
  return () => disposers.forEach((d) => d());
}

function pairedCard(getStrength, disposers) {
  const card = h("section", { class: "card stack" });
  let running = false;
  let timeout = null;
  disposers.push(() => {
    running = false;
    clearTimeout(timeout);
    stopAll();
  });
  const draw = () => {
    const match = store.get("match");
    const offset = store.get("wristband")?.offsetMs ?? 0;
    let minutes = 1;
    fill(card, 
      h("h2", {}, "Paired sound + vibration session"),
      h("p", { class: "muted" }, `Short tones within one octave of your tinnitus pitch${match ? ` (${hz(match.pitchHz)})` : ""}, each paired with a buzz. Timing correction from the Timing Lab: ${offset >= 0 ? "+" : ""}${Math.round(offset)} ms.`),
      !match ? banner("info", "Match your tinnitus first", h("a", { href: "#/measure?tab=match" }, "Go to Tinnitus match")) : null,
      h("div", { class: "row" },
        h("select", { "aria-label": "Length", onchange: (e) => (minutes = Number(e.target.value)) }, [[1, "1 minute"], [5, "5 minutes"], [10, "10 minutes"]].map(([v, l]) => h("option", { value: v }, l))),
        h("button", { class: "btn btn-primary", disabled: !match || band.status() === "none", onclick: () => run(match, offset, minutes) }, "Start"),
        band.status() === "none" ? h("span", { class: "small muted" }, "Connect the wristband (or the simulator) first.") : null));
  };
  async function run(match, offset, minutes) {
    const ctx = await ready();
    running = true;
    let pairs = 0;
    const count = h("div", { class: "countdown" }, "0");
    fill(card, h("h2", {}, "Paired session running"), count, h("p", { class: "muted small" }, "pairs played"),
      h("button", { class: "btn", onclick: () => { running = false; clearTimeout(timeout); draw(); } }, "Stop"));
    const endAt = Date.now() + minutes * 60000;
    const level = Math.min(70, match.level + 5);
    const next = () => {
      if (!running || Date.now() > endAt) {
        running = false;
        draw();
        return;
      }
      const f = match.pitchHz * 2 ** (Math.random() * 2 - 1);
      const t = ctx.currentTime + 0.25;
      playTone({ hz: Math.min(12000, Math.max(250, f)), level, start: t, duration: 0.15, ramp: 0.01 });
      band.buzzAtAudioTime(ctx, t, { ms: 150, strength: getStrength(), offsetMs: offset });
      count.textContent = String(++pairs);
      timeout = setTimeout(next, 700 + Math.random() * 600);
    };
    next();
  }
  disposers.push(band.subscribe((type) => type === "status" && !running && draw()));
  draw();
  return card;
}

function timingCard(disposers) {
  const card = h("section", { class: "card stack" });
  const lab = new TimingLab();
  let rows = store.get("timing") ?? [];
  let running = false;
  let started = false;
  const settings = { condition: "wired headphones, no correction", mode: "paired", trials: 40, level: 70, offsetMs: store.get("wristband")?.offsetMs ?? 0, deviceId: "" };
  const devices = h("select", { "aria-label": "Microphone", onchange: (e) => (settings.deviceId = e.target.value) }, h("option", { value: "" }, "Default microphone"));
  const status = h("p", { class: "muted", "aria-live": "polite" });
  const offsetInput = h("input", { type: "number", value: settings.offsetMs, oninput: (e) => (settings.offsetMs = Number(e.target.value)) });
  const results = h("div", { class: "stack" });
  disposers.push(() => {
    running = false;
    lab.stop();
  });

  card.append(
    h("h2", {}, "Timing Lab (Experiment 2)"),
    h("p", {}, "Measures how far apart the sound and the buzz really happen. The microphone hears both: the beep through your headphones or speaker, and the motor's hum."),
    h("details", {}, h("summary", {}, "How to set it up"),
      h("ol", { class: "small" },
        h("li", {}, "Quiet room. Turn off any microphone noise suppression."),
        h("li", {}, "Put the wristband's motor on the laptop, right next to the built-in microphone (or hold an external microphone against it)."),
        h("li", {}, "Put one headphone earcup or earbud next to the microphone too, so it hears the beep."),
        h("li", {}, "Run \"vibration only\" and \"beep only\" once to check that each detector only hears its own sound."),
        h("li", {}, "For each condition (wired vs. Bluetooth headphones, before and after correction), type a name and run 40 trials. Download the CSV into data/timing/ and run analysis/timing_analysis.py."))),
    h("div", { class: "grid-2" },
      h("label", { class: "field" }, "Condition name", h("input", { type: "text", value: settings.condition, oninput: (e) => { settings.condition = e.target.value; draw(); } })),
      h("label", { class: "field" }, "What to play", h("select", { onchange: (e) => { settings.mode = e.target.value; draw(); } },
        h("option", { value: "paired" }, "Beep + buzz (measure the lag)"),
        h("option", { value: "audio" }, "Beep only (sound delay, wired vs. Bluetooth)"),
        h("option", { value: "vibration" }, "Buzz only (detector check)"))),
      h("label", { class: "field" }, "Trials", h("input", { type: "number", min: 5, max: 200, value: settings.trials, oninput: (e) => (settings.trials = Number(e.target.value)) })),
      h("label", { class: "field" }, "Timing correction (ms)", h("span", { class: "hint" }, "Added to the buzz time. Use the button below after a run."),
        offsetInput),
      h("label", { class: "field" }, "Microphone", devices)),
    h("div", { class: "row" },
      h("button", { class: "btn btn-primary", onclick: run }, "Run trials"),
      h("button", { class: "btn", onclick: () => (running = false) }, "Stop"),
      h("button", { class: "btn", onclick: () => download(`timing-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.csv`, toCsv(rows)) }, "Download CSV"),
      h("button", { class: "btn", onclick: () => {
        if (!confirm("Delete all Timing Lab measurements in this browser?")) return;
        rows = [];
        store.set("timing", rows);
        draw();
      } }, "Clear")),
    status, results);
  draw();
  return card;

  async function run() {
    if (running) return;
    if (settings.mode !== "audio" && band.status() !== "serial" && band.status() !== "phone") {
      status.textContent = "Connect the USB wristband (or phone vibration) first. The simulator makes no sound to measure.";
      return;
    }
    try {
      if (!started) {
        await lab.start(settings.deviceId);
        started = true;
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
        fill(devices, h("option", { value: "" }, "Default microphone"), list.map((d) => h("option", { value: d.deviceId, selected: d.deviceId === settings.deviceId }, d.label || "Microphone")));
      }
    } catch (e) {
      status.textContent = `Microphone unavailable: ${e.message}`;
      return;
    }
    running = true;
    const condition = settings.condition.trim() || "unnamed";
    const already = rows.filter((r) => r.condition === condition && r.mode === settings.mode).length;
    for (let i = 0; i < settings.trials && running; i++) {
      status.textContent = `Trial ${i + 1} of ${settings.trials}...`;
      const r = await lab.trial({ mode: settings.mode, offsetMs: settings.offsetMs, level: settings.level });
      const actuator = band.details()?.actuator ?? band.status();
      rows = [...rows, { condition, mode: settings.mode, actuator, trial: already + i + 1, offset_ms: settings.offsetMs, ...r, time: new Date().toISOString() }];
      store.set("timing", rows);
      draw(condition);
      await new Promise((res) => setTimeout(res, 400));
    }
    running = false;
    status.textContent = "Done.";
  }

  function draw(focus = settings.condition.trim()) {
    const mine = rows.filter((r) => r.condition === focus && r.mode === settings.mode);
    const key = settings.mode === "paired" ? "lag_ms" : settings.mode === "audio" ? "tone_ms" : "vib_ms";
    const values = mine.map((r) => r[key]).filter((v) => v != null);
    const misses = mine.length - values.length;
    const st = stats(values);
    const label = { lag_ms: "buzz minus beep (ms)", tone_ms: "beep delay (ms)", vib_ms: "buzz delay (ms)" }[key];
    const conditions = [...new Set(rows.map((r) => `${r.mode}: ${r.condition}`))];
    fill(results, 
      h("h3", {}, `"${focus}" · ${settings.mode}`),
      values.length ? h("div", { class: "grid-3" },
        stat(`${st.median.toFixed(1)} ms`, "median"),
        stat(`${st.sd.toFixed(1)} ms`, "spread (SD)"),
        stat(key === "lag_ms" ? `${Math.round(st.within10 * 100)}%` : `${values.length}`, key === "lag_ms" ? "within ±10 ms" : "trials detected")) : h("p", { class: "muted" }, "No measurements for this condition yet."),
      misses ? h("p", { class: "small muted" }, `${misses} trial${misses > 1 ? "s" : ""} where the ${key === "vib_ms" ? "buzz" : key === "tone_ms" ? "beep" : "beep or buzz"} wasn't detected.`) : null,
      histogram(values, { label, target: key === "lag_ms" ? 10 : null, binWidth: key === "lag_ms" ? 4 : 5 }),
      key === "lag_ms" && values.length >= 5 ? h("div", { class: "row" },
        h("button", { class: "btn", onclick: () => {
          const offset = Math.round((settings.offsetMs - st.median) * 10) / 10;
          store.set("wristband", { offsetMs: offset, from: focus, date: new Date().toISOString() });
          settings.offsetMs = offset;
          status.textContent = `Saved a correction of ${offset} ms. Type a new condition name (e.g. "${focus}, corrected") and run again to check it.`;
          offsetInput.value = offset;
        } }, "Use this run's median as the correction")) : null,
      conditions.length ? h("p", { class: "small muted" }, `Saved conditions: ${conditions.join(" · ")}`) : null);
  }
}

function stats(v) {
  if (!v.length) return { median: 0, sd: 0, within10: 0 };
  const sorted = [...v].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1)) : 0;
  return { median: sorted[Math.floor(sorted.length / 2)], sd, within10: v.filter((x) => Math.abs(x) <= 10).length / v.length };
}

function stat(value, label) {
  return h("div", { class: "stat" }, h("div", { class: "value" }, value), h("div", { class: "label" }, label));
}
