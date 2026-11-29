import { context, playLoop, ready } from "../audio/engine.js";
import { SOUNDS, customMusicName, getSound, setCustomMusic, soundById } from "../audio/sounds.js";
import { reliefChart } from "../charts.js";
import { chanceBest, choose, createBandit, posterior, update } from "../lib/bandit.js";
import * as store from "../store.js";
import { banner, chip, fill, h, hz, pct, slider } from "../ui.js";

const MAX_VOLUME = 75;
const LENGTHS = [[1, "1 minute (demo)"], [5, "5 minutes"], [10, "10 minutes"], [20, "20 minutes"], [30, "30 minutes"]];

export function render(root) {
  const match = store.get("match");
  const saved = store.get("relief");
  let relief = saved ?? { bandit: createBandit(SOUNDS.map((s) => s.id)), sessions: [] };
  for (const s of SOUNDS) relief.bandit.arms[s.id] ??= { n: 0, sum: 0 };
  const available = () => SOUNDS.filter((s) => !s.needsPitch || match).map((s) => s.id);
  let player = null;
  let timer = null;

  const sessionCard = h("section", { class: "card stack" });
  const learnCard = h("section", { class: "card stack" });
  const historyCard = h("section", { class: "card stack" });
  root.append(
    h("h1", {}, "Relief"),
    h("p", { class: "lead" }, "Sound therapy that learns. After each session you rate your tinnitus, and the app learns which sound helps you most. It keeps trying the others now and then, in case it's wrong."),
    h("div", { class: "stack" },
      match
        ? banner("good", `Tuned to your tinnitus pitch: ${hz(match.pitchHz)}`, "The notched sounds remove a one-octave band around this pitch.")
        : banner("info", "Match your tinnitus to unlock the notched sounds", h("a", { href: "#/measure?tab=match" }, "Go to Tinnitus match")),
      banner("info", "Sound therapy gives relief; it is not a cure", "In the UNITI trial (461 patients), sound therapy alone helped a little, while CBT and hearing aids helped more. Use these sounds for comfort, and see Retrain for CBT."),
      sessionCard, learnCard, historyCard, musicCard()));
  plan();
  renderLearning();
  renderHistory();
  return () => {
    player?.stop(0.2);
    clearInterval(timer);
  };

  function plan() {
    const pick = choose(relief.bandit, Math.random, available());
    const total = relief.sessions.length;
    const odds = total ? chanceBest(relief.bandit, Math.random, 2000, available()) : null;
    let soundId = pick;
    let minutes = 1;
    let before = 5;
    const why = total
      ? `After ${total} session${total > 1 ? "s" : ""}, the app thinks ${soundById(pick).name} has a ${pct(odds[pick])} chance of being your best sound. It also picks less-tried sounds sometimes, to keep learning.`
      : "The app doesn't know you yet, so it starts by trying sounds out.";
    const select = h("select", { onchange: () => (soundId = select.value), "aria-label": "Sound" },
      SOUNDS.map((s) => h("option", { value: s.id, selected: s.id === pick, disabled: !available().includes(s.id) }, s.name + (s.needsPitch && !match ? " (needs a tinnitus match)" : ""))));
    const lengthSelect = h("select", { onchange: () => (minutes = Number(lengthSelect.value)), "aria-label": "Session length" },
      LENGTHS.map(([m, label]) => h("option", { value: m }, label)));
    fill(sessionCard, 
      h("h2", {}, "Today's session"),
      h("div", { class: "row", style: { alignItems: "baseline" } }, h("span", { class: "level-name" }, soundById(pick).name), chip("chosen by the AI", "live")),
      h("p", { class: "muted" }, soundById(pick).text),
      h("p", { class: "small" }, why),
      h("div", { class: "grid-2" },
        h("label", { class: "field" }, "Sound", h("span", { class: "hint" }, "You can override the AI's choice."), select),
        h("label", { class: "field" }, "Length", h("span", { class: "hint" }, "Clinics suggest 20-30 minutes; 1 minute is for demos."), lengthSelect)),
      slider({ label: "Right now, how loud or annoying is your tinnitus?", min: 0, max: 10, value: before, onInput: (v) => (before = v), low: "not at all", high: "extremely" }),
      h("button", { class: "btn btn-primary btn-big", onclick: () => start(soundId, minutes, before) }, "Start session"));
  }

  async function start(soundId, minutes, before) {
    const ctx = await ready();
    fill(sessionCard, h("h2", {}, soundById(soundId).name), h("p", { class: "muted" }, "Preparing the sound..."));
    const buffer = await getSound(soundId, ctx, match?.pitchHz);
    let volume = Math.min(MAX_VOLUME, match ? match.level + 5 : 40);
    player = playLoop(buffer, { level: volume });
    const endAt = Date.now() + minutes * 60000;
    const clock = h("div", { class: "countdown" });
    const tick = () => {
      const left = Math.max(0, endAt - Date.now());
      clock.textContent = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
      if (left <= 0) finish();
    };
    const finish = () => {
      clearInterval(timer);
      player?.stop(2);
      player = null;
      rateAfter(soundId, minutes, before);
    };
    fill(sessionCard, 
      h("div", { class: "row spread" }, h("h2", { style: { margin: 0 } }, soundById(soundId).name), chip("playing", "live")),
      clock,
      slider({ label: "Volume", min: 0, max: MAX_VOLUME, value: volume, onInput: (v) => { volume = v; player?.setLevel(v); }, low: "quiet", high: "max" }),
      h("p", { class: "small muted" }, "Tip: set it just below your tinnitus, so you can still faintly hear the tinnitus. Covering it completely isn't the goal."),
      h("button", { class: "btn", onclick: finish }, "Finish early"));
    tick();
    timer = setInterval(tick, 500);
  }

  function rateAfter(soundId, minutes, before) {
    let after = before;
    fill(sessionCard, 
      h("h2", {}, "How is it now?"),
      slider({ label: "Right now, how loud or annoying is your tinnitus?", min: 0, max: 10, value: after, onInput: (v) => (after = v), low: "not at all", high: "extremely" }),
      h("p", { class: "small muted" }, `Before the session you said ${before}. Be honest: a lower number afterwards is what teaches the AI.`),
      h("button", { class: "btn btn-primary btn-big", onclick: () => {
        relief = {
          bandit: update(relief.bandit, soundId, before - after),
          sessions: [...relief.sessions, { date: new Date().toISOString(), sound: soundId, minutes, before, after }],
        };
        store.set("relief", relief);
        renderLearning();
        renderHistory();
        plan();
        sessionCard.prepend(banner(before - after > 0 ? "good" : "info", `Saved: relief ${before - after > 0 ? "+" : ""}${before - after}`, "The AI updated its estimate for this sound."));
      } }, "Save and update the AI"));
  }

  function renderLearning() {
    const ids = available();
    const odds = chanceBest(relief.bandit, Math.random, 3000, ids);
    const rows = ids.map((id) => {
      const p = posterior(relief.bandit, id);
      return { name: soundById(id).name, mean: p.mean, lo: p.mean - 1.96 * p.sd, hi: p.mean + 1.96 * p.sd, n: p.n, chanceBest: odds[id] };
    });
    fill(learnCard, 
      h("h2", {}, "What the AI has learned about you"),
      h("p", { class: "muted small" }, "Each dot is the AI's best guess of how much a sound helps you; the line is its 95% range. Ranges shrink as you do more sessions."),
      reliefChart(rows),
      relief.sessions.length ? h("button", { class: "btn btn-small", onclick: () => {
        if (!confirm("Forget all relief sessions and start learning from scratch?")) return;
        relief = { bandit: createBandit(SOUNDS.map((s) => s.id)), sessions: [] };
        store.set("relief", relief);
        renderLearning();
        renderHistory();
        plan();
      } }, "Start learning again") : null);
  }

  function renderHistory() {
    const recent = [...relief.sessions].reverse().slice(0, 10);
    fill(historyCard, h("h2", {}, "Your sessions"),
      recent.length ? h("div", { class: "table-wrap" }, h("table", {},
        h("thead", {}, h("tr", {}, h("th", {}, "Date"), h("th", {}, "Sound"), h("th", { class: "num" }, "Before"), h("th", { class: "num" }, "After"), h("th", { class: "num" }, "Relief"))),
        h("tbody", {}, recent.map((s) => h("tr", {},
          h("td", {}, new Date(s.date).toLocaleString([], { dateStyle: "short", timeStyle: "short" })),
          h("td", {}, soundById(s.sound)?.name ?? s.sound),
          h("td", { class: "num" }, s.before), h("td", { class: "num" }, s.after), h("td", { class: "num" }, s.before - s.after))))))
        : h("p", { class: "muted" }, "No sessions yet."));
  }

  function musicCard() {
    const card = h("section", { class: "card stack" });
    const draw = () => {
      const name = customMusicName();
      fill(card, h("h2", {}, "Use your own music"),
        h("p", { class: "muted" }, "Choose a song file and the Notched music sound will use it, with your tinnitus pitch region taken out. The file stays on your device."),
        name ? h("div", { class: "row" }, chip(`Using: ${name}`, "done"), h("button", { class: "btn btn-small", onclick: () => { setCustomMusic(null); draw(); } }, "Use built-in music")) : null,
        h("input", { type: "file", accept: "audio/*", disabled: !match, onchange: async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          try {
            const buffer = await context().decodeAudioData(await file.arrayBuffer());
            setCustomMusic({ name: file.name, buffer });
          } catch {
            alert("Sorry, that file couldn't be read as audio.");
          }
          draw();
        } }),
        !match ? h("p", { class: "small muted" }, "Match your tinnitus first.") : null);
    };
    draw();
    return card;
  }
}
