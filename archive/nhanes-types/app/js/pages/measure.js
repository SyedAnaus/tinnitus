import { hlToLevel, playLoop, playNoiseBand, playTone, ready, stopAll } from "../audio/engine.js";
import { getSound } from "../audio/sounds.js";
import { audiogramChart } from "../charts.js";
import { createHearingTest, isDone, nextTone, record, summarize, thresholdAt } from "../lib/audiometry.js";
import { answer, consistency, createPitchMatch, currentPair, estimate, isDone as matchDone, octaveOptions } from "../lib/pitch-match.js";
import { audiogramPrior } from "../models.js";
import * as store from "../store.js";
import { banner, chip, choiceGroup, fill, h, hz, icon, label, noteName, progressBar, sleep, tabs } from "../ui.js";

const TABS = [
  { id: "hearing", label: "Hearing test" },
  { id: "somatic", label: "Jaw & neck test" },
  { id: "match", label: "Pitch match (research)" },
  { id: "ri", label: "Quiet-after-sound (research)" },
];
const EAR = {
  both: { label: "Both ears", color: "var(--signal)" },
  left: { label: "Left ear", color: "var(--slate-ink)" },
  right: { label: "Right ear", color: "var(--signal)" },
};

export function render(root) {
  const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
  const bar = h("div");
  const panel = h("div", { role: "tabpanel" });
  let cleanup = null;
  root.append(
    label("Optional measurements"),
    h("h1", { style: { marginTop: "12px" } }, "Measure"),
    h("p", { class: "lead" }, "The interview estimates your hearing from your answers. A 3-minute screening hearing test replaces that estimate with a measurement, and the type model uses it straight away."),
    bar, panel);
  const show = (id) => {
    cleanup?.();
    stopAll();
    fill(bar, tabs(TABS, id, show));
    fill(panel);
    cleanup = PANELS[id](panel);
  };
  show(TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "hearing");
  return () => cleanup?.();
}

const PANELS = { hearing: hearingPanel, match: matchPanel, somatic: somaticPanel, ri: riPanel };

// ---------- Hearing test ----------

function hearingPanel(panel) {
  // Each start of the test is a new session; anything still running from an older session stops itself.
  let session = 0;
  let disposed = false;
  const live = (id) => !disposed && id === session;
  const cleanups = [];
  intro();
  return () => {
    disposed = true;
    cleanups.forEach((f) => f());
    stopAll();
  };

  function intro() {
    session++;
    stopAll();
    const saved = store.get("hearing");
    let ears = "both";
    fill(panel, h("div", { class: "stack" },
      saved ? hearingResults(saved) : null,
      saved && store.get("interview")?.age != null ? h("a", { class: "tile cream row spread", href: "#/summary", style: { textDecoration: "none" } },
        h("div", {}, label("Your profile now uses this measurement", null), h("div", { class: "serif", style: { fontSize: "1.6rem", marginTop: "8px" } }, "See the updated clinician summary")),
        h("span", { class: "arrow-btn" }, icon("arrow"))) : null,
      h("section", { class: "tile stack" },
        h("h2", {}, saved ? "Take the test again" : "Smart hearing test"),
        h("p", {}, "You'll hear short beeps at different pitches and loudness levels. After each answer, the AI picks the beep it expects to learn the most from, so it needs about half as many beeps as the standard clinical method."),
        h("ul", { class: "muted" },
          h("li", {}, "Find a quiet room and put on headphones. Wired headphones work best, because Bluetooth can drop very quiet sounds."),
          h("li", {}, "You'll set your computer volume once at the start. Don't change it afterwards."),
          h("li", {}, "It takes about 3 minutes per ear.")),
        choiceGroup({ legend: "Which ears?", value: ears, onChange: (v) => (ears = v),
          options: [{ id: "both", label: "Both ears together (quickest)" }, { id: "left-right", label: "Left ear, then right ear" }] }),
        h("div", {}, h("button", { class: "btn primary big", onclick: () => sideCheck(ears === "both" ? ["both"] : ["left", "right"], ++session) }, "Start")))));
  }

  async function sideCheck(ears, id) {
    await ready();
    if (!live(id)) return;
    const play = () => playTone({ hz: 1000, level: 55, duration: 0.3, pulses: 2, ear: "left" });
    const note = h("div");
    fill(panel, h("section", { class: "tile stack" },
      h("h2", {}, "Step 1: check your headphones"),
      h("p", {}, "Which side did you hear the beeps on?"),
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: play }, "Play again"),
        ...[["left", "Left"], ["right", "Right"], ["both", "Both / middle"]].map(([side, label]) =>
          h("button", { class: "btn primary", onclick: () => {
            if (side === "left") volumeStep(ears, id);
            else fill(note, banner("soon", "Check your headphones", side === "right"
              ? "That beep was meant for your left ear. Your headphones may be on backwards: swap them and play again."
              : "That beep was meant for your left ear only. Make sure both sides of your headphones are plugged in and working."));
          } }, label))),
      note));
    play();
  }

  function volumeStep(ears, id) {
    let on = true;
    const loop = async () => {
      while (on && live(id)) {
        playTone({ hz: 1000, level: 60, duration: 0.5 });
        await sleep(1000);
      }
    };
    loop();
    fill(panel, h("section", { class: "tile stack" },
      h("h2", {}, "Step 2: set your volume"),
      h("p", {}, "Adjust your computer's volume until these beeps sound about as loud as normal conversation: clear, but not loud."),
      banner("info", "Don't change the volume after this", "This sets the app's loudness scale. The app never plays anything much louder than this."),
      h("button", { class: "btn primary big", onclick: () => { on = false; practice(ears, id); } }, "Done")));
    cleanups.push(() => (on = false));
  }

  function practice(ears, id) {
    const status = h("p", { class: "muted", "aria-live": "polite" }, "Press the button (or the Space bar) as soon as you hear beeps.");
    const button = h("button", { class: "hear-button" }, "I hear it");
    fill(panel, h("section", { class: "tile stack" }, h("h2", {}, "Step 3: practice"), h("div", { class: "hear-zone" }, button, status)));
    const attempt = async () => {
      const r = await trial({ frequency: 1000, level: 40 }, "both", false, button, cleanups);
      if (!live(id)) return;
      if (r.heard) {
        status.textContent = "That's it. The real test is next: the beeps will get quiet, and missing some is normal.";
        await sleep(2200);
        if (live(id)) runTest(ears, id);
      } else {
        status.textContent = r.early ? "Wait until you hear the beeps, then press." : "Didn't catch that. Listen for three short beeps...";
        await sleep(1200);
        if (live(id)) attempt();
      }
    };
    attempt();
  }

  async function runTest(ears, id) {
    const prior = await audiogramPrior();
    const age = store.get("interview")?.age ?? 45;
    const results = {};
    for (const ear of ears) {
      results[ear] = await runEar(ear, prior, age, id);
      if (!live(id)) return;
    }
    store.set("hearing", { date: new Date().toISOString(), ears: results });
    intro();
  }

  async function runEar(ear, prior, age, id) {
    const test = createHearingTest(prior, age);
    const chart = h("div");
    const progress = h("div");
    const status = h("p", { class: "muted", "aria-live": "polite" }, "Listen...");
    const button = h("button", { class: "hear-button" }, "I hear it");
    fill(panel, h("section", { class: "tile stack" },
      h("div", { class: "row spread" }, h("h2", { style: { margin: 0 } }, `Testing: ${EAR[ear].label}`),
        h("button", { class: "btn small", onclick: intro }, "Stop")),
      progress, h("div", { class: "hear-zone" }, button, status), chart,
      h("p", { class: "small muted" }, "The shaded area is how unsure the AI still is about each pitch. Watch it shrink as you answer.")));
    let falseAlarms = 0;
    let catchTrials = 0;
    const update = () => {
      const sum = summarize(test);
      fill(chart, audiogramChart([{ ...EAR[ear], points: sum }]));
      fill(progress, progressBar(progressOf(test, sum)), h("div", { class: "small muted", style: { marginTop: "6px" } }, `${test.trials.length} beeps so far`));
    };
    update();
    while (live(id) && !isDone(test)) {
      const tone = nextTone(test);
      const silent = test.trials.length >= 4 && Math.random() < 0.08; // occasional silent check
      status.textContent = "Listen...";
      const r = await trial(tone, ear, silent, button, cleanups);
      if (!live(id)) break;
      if (silent) {
        catchTrials++;
        if (r.heard) {
          falseAlarms++;
          status.textContent = "That one was silent. Only press when you're sure you hear beeps.";
          await sleep(1500);
        }
        continue;
      }
      if (r.early) {
        status.textContent = "Wait until you hear the beeps.";
        await sleep(1000);
        continue;
      }
      record(test, tone.frequency, tone.level, r.heard);
      update();
      await sleep(250 + Math.random() * 450);
    }
    const summary = summarize(test).map((s) => ({ frequency: s.frequency, mean: round1(s.mean), sd: round1(s.sd), lo: s.lo, hi: s.hi, beyondRange: round1(s.beyondRange), tones: s.tones }));
    return { summary, tones: test.trials.length, falseAlarms, catchTrials };
  }
}

// One beep (three short pulses) at a random moment; resolves with { heard } or { early }.
async function trial({ frequency, level }, ear, silent, button, cleanups) {
  const c = await ready();
  const start = c.currentTime + 0.6 + Math.random() * 1.6;
  const pulses = 3;
  const duration = 0.22;
  const gap = 0.18;
  if (!silent) playTone({ hz: frequency, level: hlToLevel(level, frequency), start, duration, gap, pulses, ear });
  const windowEnd = start + pulses * duration + (pulses - 1) * gap + 1.0;
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      button.removeEventListener("click", press);
      document.removeEventListener("keydown", key);
      resolve(r);
    };
    const press = () => {
      button.classList.add("pressed");
      setTimeout(() => button.classList.remove("pressed"), 120);
      if (silent) finish({ heard: true });
      else if (c.currentTime < start + 0.08) {
        stopAll();
        finish({ early: true });
      } else finish({ heard: true });
    };
    const key = (e) => {
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        press();
      }
    };
    button.addEventListener("click", press);
    document.addEventListener("keydown", key);
    cleanups.push(() => finish({ heard: false }));
    const timer = setTimeout(() => finish({ heard: false }), (windowEnd - c.currentTime) * 1000);
  });
}

function progressOf(test, sum) {
  const o = test.options;
  const each = sum.map((s) => (s.beyondRange >= 0.9 ? 1 : Math.min(1, Math.max(0, (25 - s.sd) / (25 - o.targetSd)))));
  return Math.max(each.reduce((a, b) => a + b, 0) / each.length, test.trials.length / o.maxTrials);
}

const round1 = (v) => Math.round(v * 10) / 10;

function average(summary, freqs) {
  const v = summary.filter((s) => freqs.includes(s.frequency)).map((s) => s.mean);
  return v.reduce((a, b) => a + b, 0) / v.length;
}

export function describeHearing(summary) {
  const speech = average(summary, [500, 1000, 2000, 4000]);
  const high = average(summary, [3000, 4000, 6000]);
  const grade = speech < 20 ? "in the typical range" : speech < 35 ? "a mild loss" : speech < 50 ? "a moderate loss" : "a moderately severe or greater loss";
  return { speech, high, text: `Speech pitches average ${Math.round(speech)} dB HL (${grade}); high pitches (3-6 kHz) average ${Math.round(high)} dB HL${high >= 25 ? ", higher than typical" : ""}.` };
}

export function hearingResults(rec) {
  const ears = Object.entries(rec.ears).map(([ear, r]) => ({ ...EAR[ear], points: r.summary }));
  return h("section", { class: "tile stack" },
    h("div", { class: "row spread" }, h("h2", { style: { margin: 0 } }, "Your hearing (screening estimate)"), chip(new Date(rec.date).toLocaleDateString())),
    audiogramChart(ears),
    Object.entries(rec.ears).map(([ear, r]) => h("p", {}, h("strong", {}, `${EAR[ear].label}: `), describeHearing(r.summary).text,
      h("span", { class: "muted small" }, ` (${r.tones} beeps${r.catchTrials ? `, ${r.falseAlarms} of ${r.catchTrials} silent checks pressed` : ""})`))),
    banner("info", "A screening estimate, not a diagnosis", "Computers and headphones aren't calibrated like clinic equipment, so exact numbers can be off by 10 dB or more. The shape is more meaningful: a dip or slope at high pitches is common with tinnitus. An audiologist can measure your hearing properly."));
}

// ---------- Tinnitus match ----------

const TYPES = [
  { id: "tone", label: "Ringing, whistle or tone", range: [250, 12000], demo: 4000 },
  { id: "hiss", label: "Hiss, 'shhh' or steam", range: [250, 12000], demo: 4000 },
  { id: "pulse", label: "Chirping, crickets or pulsing", range: [250, 12000], demo: 4000 },
  { id: "buzz", label: "Low buzz, hum or roar", range: [100, 2000], demo: 250 },
];

function playMatchSound(type, f, level, ear) {
  if (type === "hiss" || type === "buzz") return playNoiseBand({ hz: f, level, duration: 1, ear });
  if (type === "pulse") return playTone({ hz: f, level, duration: 0.1, gap: 0.08, pulses: 6, ear });
  return playTone({ hz: f, level, duration: 1, ear });
}

// Comparison sounds play about 15 dB above the person's threshold (from the hearing test), so the
// choice is about pitch, not loudness.
function comfortableLevel(f) {
  const hearing = store.get("hearing");
  const summary = hearing ? Object.values(hearing.ears)[0].summary : null;
  const threshold = summary ? Math.min(55, thresholdAt(summary, Math.min(8000, Math.max(500, f)))) : 15;
  return Math.min(75, hlToLevel(threshold + 15, f));
}

export function matchSummary(m) {
  return h("section", { class: "tile stack" },
    h("div", { class: "row spread" }, h("h2", { style: { margin: 0 } }, "Your tinnitus match"), chip(new Date(m.date).toLocaleDateString())),
    h("div", { class: "grid cols-3" },
      h("div", { class: "stat" }, h("div", { class: "value" }, hz(m.pitchHz)), h("div", { class: "label" }, `pitch (musical note ${noteName(m.pitchHz)})`)),
      h("div", { class: "stat" }, h("div", { class: "value" }, m.sl != null ? `${Math.round(m.sl)} dB` : `level ${Math.round(m.level)}`),
        h("div", { class: "label" }, m.sl != null ? "loudness above your hearing threshold" : "loudness on the app's scale")),
      h("div", { class: "stat" }, h("div", { class: "value" }, m.rating), h("div", { class: "label" }, `two matches ${m.spread.toFixed(1)} semitones apart`))),
    m.rating !== "consistent" ? banner("soon", "Your two matches disagreed", m.rating === "octave confusion"
      ? "They were about an octave apart, which is very common. Try matching again and listen carefully during the octave check."
      : "Try again in a quieter room. Tinnitus pitch is hard to match and often varies from day to day.") : null);
}

function matchPanel(panel) {
  let cancelled = false;
  const st = { ear: store.get("match")?.ear ?? "both", type: store.get("match")?.type ?? "tone", runs: [] };
  const playEar = () => (st.ear === "left" ? "right" : st.ear === "right" ? "left" : "both");
  const range = () => TYPES.find((t) => t.id === st.type).range;
  start();
  return () => {
    cancelled = true;
    stopAll();
  };

  function start() {
    const saved = store.get("match");
    fill(panel, h("div", { class: "stack" },
      saved ? matchSummary(saved) : null,
      h("section", { class: "tile stack" },
        h("h2", {}, saved ? "Match again" : "Match your tinnitus"),
        h("p", {}, "You'll compare pairs of sounds and pick the one closer to your tinnitus. It takes about 3 minutes. Do the hearing test first if you can: it makes the comparison sounds equally comfortable."),
        choiceGroup({ legend: "Where do you hear your tinnitus?", value: st.ear, onChange: (v) => (st.ear = v),
          options: [{ id: "both", label: "Both ears or in my head" }, { id: "left", label: "Mostly left ear" }, { id: "right", label: "Mostly right ear" }] }),
        h("p", { class: "small muted" }, "If it's on one side, the comparison sounds play in your other ear, as clinics do, so they don't blend with your tinnitus."),
        choiceGroup({ legend: "What does it sound like most?", value: st.type, onChange: (v) => (st.type = v), options: TYPES }),
        h("div", { class: "row" },
          h("button", { class: "btn", onclick: async () => {
            await ready();
            const t = TYPES.find((x) => x.id === st.type);
            playMatchSound(t.id, t.demo, comfortableLevel(t.demo), playEar());
          } }, "Hear an example"),
          h("button", { class: "btn primary big", onclick: async () => {
            await ready();
            st.runs = [];
            pitchRound(1);
          } }, "Start matching")))));
  }

  function pitchRound(round) {
    let m = createPitchMatch({ minHz: range()[0], maxHz: range()[1] });
    const step = () => {
      if (cancelled) return;
      const { a, b } = currentPair(m);
      const play = (f) => playMatchSound(st.type, f, comfortableLevel(f), playEar());
      fill(panel, h("section", { class: "tile stack" },
        h("div", { class: "row spread" }, h("h2", { style: { margin: 0 } }, `Pitch: round ${round} of 2`),
          h("div", { class: "steps-dots", "aria-label": `Step ${m.answers.length + 1} of ${m.steps}` }, Array.from({ length: m.steps }, (_, i) => h("i", { class: i < m.answers.length ? "on" : "" })))),
        h("p", {}, "Which sound is closer in pitch to your tinnitus? You can replay them."),
        h("div", { class: "row" },
          h("button", { class: "btn big", onclick: () => play(a) }, "Play A"),
          h("button", { class: "btn big", onclick: () => play(b) }, "Play B")),
        h("div", { class: "row" },
          h("button", { class: "btn primary", onclick: () => choose("a") }, "A is closer"),
          h("button", { class: "btn primary", onclick: () => choose("b") }, "B is closer"))));
      play(a);
      setTimeout(() => !cancelled && play(b), 1400);
    };
    const choose = (c) => {
      stopAll();
      m = answer(m, c);
      if (matchDone(m)) octaveCheck(estimate(m), round);
      else step();
    };
    step();
  }

  function octaveCheck(f, round) {
    const options = octaveOptions(f, range()[0], range()[1]);
    const play = (x) => playMatchSound(st.type, x, comfortableLevel(x), playEar());
    fill(panel, h("section", { class: "tile stack" },
      h("h2", {}, "Octave check"),
      h("p", {}, "People often pick a sound exactly one octave too high or too low. Which of these is closest to your tinnitus?"),
      h("div", { class: "row" }, options.map((x, i) => h("button", { class: "btn big", onclick: () => play(x) }, `Play ${i + 1}`))),
      h("div", { class: "row" }, options.map((x, i) => h("button", { class: "btn primary", onclick: () => {
        stopAll();
        st.runs.push(x);
        if (round === 1) pitchRound(2);
        else loudnessStep();
      } }, `${i + 1} is closest`)))));
    options.forEach((x, i) => setTimeout(() => !cancelled && play(x), i * 1400));
  }

  function loudnessStep() {
    const c = consistency(st.runs);
    const pitch = c.hz;
    let level = Math.max(0, comfortableLevel(pitch) - 10);
    const shown = h("span", { class: "slider-value" });
    const show = () => (shown.textContent = `level ${Math.round(level)}`);
    show();
    const play = () => playMatchSound(st.type, pitch, level, playEar());
    const adjust = (d) => {
      level = Math.min(75, Math.max(-5, level + d));
      show();
      stopAll();
      play();
    };
    fill(panel, h("section", { class: "tile stack" },
      h("h2", {}, `Your pitch: about ${hz(pitch)}`),
      h("p", {}, "Last step: change this sound's loudness until it's as loud as your tinnitus."),
      h("div", { class: "row" },
        h("button", { class: "btn big", onclick: play }, "Play"),
        h("button", { class: "btn", onclick: () => adjust(-2) }, "Softer"),
        h("button", { class: "btn", onclick: () => adjust(2) }, "Louder"),
        shown),
      h("button", { class: "btn primary big", onclick: () => save(c, pitch, level) }, "It matches my tinnitus")));
    play();
  }

  function save(c, pitch, level) {
    const hearing = store.get("hearing");
    let sl = null;
    if (hearing) {
      const summary = Object.values(hearing.ears)[0].summary;
      sl = level - hlToLevel(thresholdAt(summary, Math.min(8000, Math.max(500, pitch))), pitch);
    }
    store.set("match", { date: new Date().toISOString(), ear: st.ear, type: st.type, pitchHz: Math.round(pitch), runs: st.runs.map(Math.round), spread: c.spreadSemitones, rating: c.rating, level, sl });
    start();
  }
}

// ---------- Jaw & neck (somatic) test ----------

const MANEUVERS = [
  { id: "clench", text: "Clench your teeth together firmly." },
  { id: "open", text: "Open your mouth as wide as is comfortable." },
  { id: "jaw_forward", text: "Push your lower jaw forward (jut out your chin)." },
  { id: "forehead", text: "Press your forehead into your palm, resisting with your hand." },
  { id: "turn", text: "Turn your head as far as is comfortable to one side, then the other." },
  { id: "back", text: "Press the back of your head into your clasped hands, resisting." },
];
const CHANGES = [{ id: "none", label: "No change" }, { id: "louder", label: "Louder" }, { id: "quieter", label: "Quieter" }, { id: "pitch", label: "Pitch changed" }];

export function somaticSummary(s) {
  return s.changed > 0
    ? banner("info", `Your tinnitus changed with ${s.changed} of ${MANEUVERS.length} movements`,
      "This is called somatic modulation. Studies find it in roughly 60-80% of people with tinnitus. It suggests your jaw or neck muscles play a part. A clinician can check whether jaw or neck treatment, such as physiotherapy or dental care, could help. It isn't a diagnosis on its own.")
    : banner("info", "Your tinnitus didn't change with these movements", "So jaw and neck muscles probably aren't a big part of your tinnitus. That's useful to know too.");
}

function somaticPanel(panel) {
  const saved = store.get("somatic");
  const answers = { ...(saved?.answers ?? {}) };
  const out = h("div");
  fill(panel, h("div", { class: "stack" },
    banner("soon", "Be gentle", "Stop if anything hurts, and skip any movement if you have a jaw or neck injury."),
    h("section", { class: "tile" },
      h("h2", {}, "Does moving your jaw or neck change your tinnitus?"),
      h("p", { class: "muted" }, "Do each movement for about 5 seconds while listening to your tinnitus."),
      MANEUVERS.map((m) => choiceGroup({ legend: m.text, options: CHANGES, value: answers[m.id], onChange: (v) => (answers[m.id] = v) })),
      h("div", { style: { marginTop: "20px" } }, h("button", { class: "btn primary big", onclick: () => {
        if (MANEUVERS.some((m) => !answers[m.id])) {
          fill(out, banner("soon", "Answer every movement", "Choose \"No change\" if nothing happened."));
          return;
        }
        const changed = MANEUVERS.filter((m) => answers[m.id] !== "none").length;
        const result = { date: new Date().toISOString(), answers, changed };
        store.set("somatic", result);
        // The interview's jaw-and-neck question gets the measured answer, unless the person already answered it.
        const interview = store.get("interview");
        if (interview?.answers && !("somatic_modulation" in interview.answers)) {
          store.set("interview", { ...interview, answers: { ...interview.answers, somatic_modulation: changed > 0 ? "yes" : "no" }, sources: { ...interview.sources, somatic_modulation: "measure" } });
        }
        fill(out, somaticSummary(result));
      } }, "See result"))),
    out));
  if (saved) fill(out, somaticSummary(saved));
  return () => {};
}

// ---------- Residual inhibition ("quiet after sound") test ----------

function riPanel(panel) {
  let session = 0;
  let disposed = false;
  const live = (id) => !disposed && id === session;
  let loop = null;
  let timer = null;
  const match = store.get("match");
  const show = (...children) => fill(panel, h("section", { class: "tile stack" }, ...children));
  if (!match) {
    show(h("h2", {}, "Quiet-after-sound test"), h("p", {}, "Match your tinnitus first: this test plays a sound tuned to its pitch."),
      h("a", { class: "btn primary", href: "#/measure?tab=match" }, "Go to Tinnitus match"));
    return () => {};
  }
  const saved = store.get("ri");
  intro();
  return () => {
    disposed = true;
    loop?.stop(0.1);
    clearInterval(timer);
  };

  function intro() {
    session++;
    loop?.stop(0.2);
    loop = null;
    clearInterval(timer);
    show(h("h2", {}, "Quiet-after-sound test"),
      h("p", {}, `For 60 seconds you'll hear a soft "shhh" centred on your tinnitus pitch (${hz(match.pitchHz)}), a little louder than your tinnitus. When it stops, notice whether your tinnitus is quieter for a while. This is called residual inhibition.`),
      saved ? h("p", { class: "muted" }, `Last time: ${riText(saved)}`) : null,
      h("button", { class: "btn primary big", onclick: run }, "Start (60 seconds)"));
  }

  async function run() {
    const id = ++session;
    const ctx = await ready();
    const count = h("div", { class: "countdown" }, "60");
    show(h("h2", {}, "Listening..."), h("p", { class: "muted" }, "Relax and let the sound play."), count, h("button", { class: "btn", onclick: intro }, "Stop"));
    const buffer = await getSound("band", ctx, match.pitchHz);
    if (!live(id)) return;
    loop = playLoop(buffer, { level: Math.min(75, match.level + 10), fadeIn: 1 });
    let left = 60;
    timer = setInterval(() => {
      left -= 1;
      count.textContent = String(left);
      if (left <= 0) {
        clearInterval(timer);
        loop.stop(0.3);
        ask();
      }
    }, 1000);
  }

  function ask() {
    show(h("h2", {}, "The sound has stopped"), h("p", {}, "Right now, compared with before the test, your tinnitus is..."),
      h("div", { class: "row" }, [["gone", "Gone"], ["quieter", "Quieter"], ["same", "The same"], ["louder", "Louder"]].map(([id, label]) =>
        h("button", { class: "btn primary", onclick: () => (id === "gone" || id === "quieter" ? stopwatch(id) : save(id, 0)) }, label))));
  }

  function stopwatch(result) {
    const begun = performance.now();
    const shown = h("div", { class: "countdown" }, "0 s");
    timer = setInterval(() => (shown.textContent = `${Math.round((performance.now() - begun) / 1000)} s`), 250);
    show(h("h2", {}, "Press when your tinnitus is back to normal"), shown,
      h("button", { class: "btn primary big", onclick: () => {
        clearInterval(timer);
        save(result, Math.round((performance.now() - begun) / 1000));
      } }, "It's back"));
  }

  function save(result, seconds) {
    const r = { date: new Date().toISOString(), result, seconds };
    store.set("ri", r);
    show(h("h2", {}, "Result"), h("p", {}, riText(r)),
      h("p", { class: "muted" }, "Residual inhibition is temporary, but it shows that sound can change what you hear. Researchers are testing whether it predicts who benefits from sound therapy."),
      h("a", { class: "btn primary", href: "#/summary" }, "See the clinician summary"));
  }
}

export function riText(r) {
  if (r.result === "gone" || r.result === "quieter") return `Tinnitus was ${r.result === "gone" ? "gone" : "quieter"} for about ${r.seconds} seconds after the sound.`;
  return r.result === "same" ? "No change after the sound." : "Tinnitus was louder after the sound. Avoid this kind of sound for now.";
}
