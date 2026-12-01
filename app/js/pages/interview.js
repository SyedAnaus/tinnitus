// The interview: a chat on the left, the live prediction on the right.
// The engine (lib/intake.js) decides what to ask and when to stop; this page talks, listens and draws.

import { audiogramChart, rangeMeter, ringGauge } from "../charts.js";
import * as I from "../lib/intake.js";
import { understand } from "../lib/nlu.js";
import { LEVELS, RED_FLAG_QUESTIONS } from "../lib/redflags.js";
import { VERDICTS } from "../lib/response.js";
import * as T from "../lib/thi.js";
import { allModels } from "../models.js";
import * as store from "../store.js";
import { banner, chip, fill, h, icon, label, pct, sleep } from "../ui.js";

const OPENERS = ["Got it.", "Thanks.", "Noted.", "OK.", "Thank you."];
const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const FREQS = [125, 250, 500, 1000, 2000, 4000, 8000];
const DURATION_TEXT = { lt1m: "less than a month", "1to3m": "1 to 3 months", gt3m: "more than 3 months" };
const AUDIOGRAM_TEXT = { flat: "flat", gentle: "gently sloping at high pitches", steep: "steeply sloping at high pitches", other: "another shape" };
const REPLAY_TEXT = { age: "How old were they?", duration: "How long had they had tinnitus?", side: "Where did they hear it?", thi_total: "What was their THI score before treatment?" };

export async function render(root) {
  const models = await allModels();
  const { response, thi } = models;
  const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
  let disposed = false;
  let busy = false;
  let pending = null; // the question waiting for an answer
  let fast = false;
  let replayCase = null;
  let revealed = false;

  let session = store.get("intake");
  const wantsReplay = params.has("replay");
  if (!session || session.version !== 3 || params.has("new") || wantsReplay || session.mode === "replay") {
    session = wantsReplay ? null : I.createSession("patient");
  }
  let log = !session || session.mode === "replay" ? [] : store.get("intakeLog") ?? [];

  // ---------- Layout ----------
  const ticker = h("div", { class: "ticker", "aria-label": "Live summary" });
  const messages = h("div", { class: "messages", "aria-live": "polite" });
  const replies = h("div", { class: "replies" });
  const input = h("textarea", { rows: 1, placeholder: "Type an answer, or describe your tinnitus...", "aria-label": "Your message",
    onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } },
    oninput: () => { sendBtn.disabled = !input.value.trim(); input.style.height = "auto"; input.style.height = `${Math.min(160, input.scrollHeight)}px`; } });
  const sendBtn = h("button", { class: "send", type: "button", "aria-label": "Send", disabled: true, onclick: () => send() }, icon("send"));
  const composer = h("div", { class: "composer" }, input, sendBtn);
  const undoBtn = h("button", { class: "icon-btn", type: "button", title: "Undo my last answer", "aria-label": "Undo my last answer", onclick: () => doUndo() }, icon("undo"));
  const status = h("span", { class: "tiny faint" }, h("i", { class: "status-dot" }), wantsReplay ? "Replaying a real patient" : "Runs on this device");
  const chat = h("section", { class: "tile chat-tile", "aria-label": "Interview" },
    h("div", { class: "chat-head" },
      h("div", { class: "avatar" }, icon("wave")),
      h("div", { class: "who" }, h("b", {}, "NOVA-T"), status),
      h("div", { class: "actions" }, undoBtn,
        h("button", { class: "icon-btn", type: "button", title: "Replay a real patient", "aria-label": "Replay a real patient", onclick: () => { location.hash = `#/interview?replay=${Date.now()}`; } }, icon("replay")),
        h("button", { class: "icon-btn", type: "button", title: "Start again", "aria-label": "Start again", onclick: restart }, icon("restart")))),
    messages, replies, composer);
  const panel = h("aside", { class: "panel", "aria-label": "Live prediction" });
  const layout = h("div", { class: "interview", "data-view": "chat" }, chat, panel);
  const switcher = h("div", { class: "view-switch tabs" },
    ...[["chat", "Chat"], ["profile", "Live prediction"]].map(([id, text]) => h("button", { "aria-selected": String(id === "chat"), onclick: (e) => {
      layout.dataset.view = id;
      for (const b of e.target.parentElement.children) b.setAttribute("aria-selected", String(b === e.target));
    } }, text)));
  root.append(ticker, switcher, layout);

  // ---------- Messages ----------
  const scrollDown = () => { messages.scrollTop = messages.scrollHeight; };

  function addMessage(m, keep = true) {
    const el = h("div", { class: `msg ${m.from}` },
      h("div", { class: "bubble" }, m.node ?? m.text),
      m.found?.length ? h("div", { class: "found" }, m.found.map((f) => chip(f))) : null,
      m.meta ? h("div", { class: "meta" }, m.meta) : null);
    messages.append(el);
    if (keep && session?.mode !== "replay") {
      log.push({ from: m.from, text: m.text ?? m.node?.textContent ?? "", meta: m.meta, found: m.found });
      store.set("intakeLog", log);
    }
    scrollDown();
    return el;
  }

  async function say(text, extra = {}) {
    if (disposed) return null;
    const wait = fast || reduceMotion() ? 0 : Math.min(900, 260 + String(text ?? "").length * 5);
    if (wait) {
      const typing = h("div", { class: "msg ai" }, h("div", { class: "typing", "aria-label": "NOVA-T is typing" }, h("i"), h("i"), h("i")));
      messages.append(typing);
      scrollDown();
      await sleep(wait);
      typing.remove();
    }
    if (disposed) return null;
    return addMessage({ from: "ai", text, ...extra });
  }
  const me = (text, meta) => addMessage({ from: "me", text, meta });

  // ---------- Saving and the live panel ----------
  function save() {
    if (session.mode !== "replay") store.set("intake", session);
  }

  function refresh(current = null) {
    const sum = I.summarize(session, models);
    drawTicker(sum, current);
    drawPanel(sum, current);
    undoBtn.disabled = !session.order.length || session.mode === "replay";
    return sum;
  }

  const item = (k, v, optional = false) => h("div", { class: optional ? "optional" : null }, h("span", { class: "k" }, k), h("span", { class: "v" }, v));

  function drawTicker(sum, current) {
    const p = sum.prediction;
    const settled = session.stop || p.settled >= I.STOP_AT;
    fill(ticker,
      item("Session", session.mode === "replay" ? `Replay · patient ${session.caseId}` : "Patient", true),
      h("i", { class: "sep" }),
      item("Chance of benefit", `${pct(p.mean)} · ${pct(p.lo)}-${pct(p.hi)}`),
      item("Verdict", `${settled ? "" : "leaning "}${VERDICTS[p.leading].short}`),
      item("Settled", pct(p.settled)),
      item("Questions", `${sum.asked} of ${sum.possible}`),
      h("i", { class: "sep" }),
      item("Model", `reduced · ${response.n} patients`, true),
      current ? item("Now asking", I.SHORT[current] ?? `THI item ${I.itemIndex(current) + 1}`, true) : null);
  }

  function drawPanel(sum, current) {
    const p = sum.prediction;
    const settled = Boolean(session.stop) || p.settled >= I.STOP_AT;
    const v = VERDICTS[p.leading];
    const lead = h("section", { class: `tile slate p-lead verdict-${settled ? p.leading : "open"}` },
      h("div", { class: "row spread" }, label("Chance sound therapy helps", null),
        h("span", { class: "chip on-slate" }, settled ? v.label : `Leaning: ${v.short.toLowerCase()}`)),
      h("div", { class: "row spread", style: { alignItems: "end" } },
        h("div", { class: "figure" }, pct(p.mean)),
        h("div", { class: "small", style: { textAlign: "right", opacity: 0.85 } }, `likely between`, h("br"), `${pct(p.lo)} and ${pct(p.hi)}`)),
      rangeMeter(p),
      h("p", { class: "tiny", style: { margin: 0, opacity: 0.8 } }, settled ? v.text
        : "The range covers the model's own uncertainty and the answers it doesn't have yet. It narrows as you answer."));
    const verdicts = p.verdicts;
    const ring = h("section", { class: "tile p-ring" },
      ringGauge(p.settled, "settled"),
      h("p", { class: "tiny faint", style: { margin: "4px 0 8px" } }, `Stops at ${pct(I.STOP_AT)}`),
      h("div", { class: "verdict-odds" },
        [["likely", "Likely"], ["uncertain", "Can't tell"], ["unlikely", "Unlikely"]].map(([k, t]) =>
          h("div", { class: k === p.leading ? "lead" : null }, h("span", {}, t), h("span", { class: "mono" }, pct(verdicts[k]))))));

    const status = (id) => {
      if (id === current) return h("span", { class: "now" }, "asking now");
      const a = session.answers[id];
      if (id in session.answers) return a == null ? h("span", { class: "faint" }, "not sure") : h("span", {}, I.answerText(id, a, models), session.sources[id] === "story" ? h("span", { class: "tiny faint" }, " · your words") : null);
      return h("span", { class: "faint" }, session.stop ? "not needed" : "-");
    };
    const est = sum.thiEstimate;
    const thiValue = sum.thiTotal != null
      ? h("span", {}, `${sum.thiTotal} (${T.grade(sum.thiTotal).label.toLowerCase()})`)
      : session.mode === "replay" ? status("thi_total")
        : h("span", {}, sum.itemsAnswered ? `${est.known} so far · probably ${Math.round(est.lo)}-${Math.round(est.hi)}` : "probably " + `${Math.round(est.lo)}-${Math.round(est.hi)}`,
          h("span", { class: "tiny faint" }, ` · ${sum.itemsAnswered} of 25 items`));
    const dots = session.mode === "replay" ? null : h("div", { class: "dots" }, thi.order.map((i) => {
      const id = `thi${i + 1}`;
      const v2 = session.items[i];
      const cls = id === current ? "current" : v2 != null ? "answered" : session.stop || session.thiSkipped || sum.thiTotal != null ? "skipped" : "";
      return h("i", { class: cls, title: `THI item ${i + 1}: ${v2 != null ? T.answerOf(v2) : id === current ? "asking now" : cls === "skipped" ? "not needed" : "not asked yet"}` });
    }));
    const knows = h("section", { class: "tile" },
      h("div", { class: "tile-head" }, label("What NOVA-T knows"), h("span", { class: "mono small" }, `${sum.asked} of ${sum.possible} questions`)),
      h("dl", { class: "kv knows" },
        h("dt", {}, "Age"), h("dd", {}, status("age"), sum.outOfRange ? h("div", { class: "tiny", style: { color: "var(--signal-ink)" } }, `Outside the study's ages (${response.population.age_range.join("-")})`) : null),
        h("dt", {}, "How long"), h("dd", {}, status("duration")),
        h("dt", {}, "Where"), h("dd", {}, status("side")),
        h("dt", {}, "THI score"), h("dd", {}, thiValue)),
      dots ? h("div", { style: { marginTop: "14px" } }, h("div", { class: "tiny faint", style: { marginBottom: "8px" } }, "Questionnaire items, in the order NOVA-T asks them"), dots,
        h("div", { class: "legend", style: { marginTop: "10px" } },
          h("span", {}, h("i", { class: "answered" }), "answered"), h("span", {}, h("i", { class: "skipped" }), "estimated, not asked"),
          h("span", {}, h("i"), "not asked yet"))) : null);
    const context = h("section", { class: "tile p-half" },
      label("Behind the prediction", "slate"),
      h("p", { class: "small muted", style: { margin: "12px 0 0" } }, `A reduced model trained on ${response.n} patients who had 7 days of sound masking (Cai et al. 2017). `
        + `In that study, adding a full hearing test and tinnitus matching (23 characteristics) didn't predict better: AUC ${response.evaluation.full.auc.toFixed(2)} vs ${response.evaluation.reduced.auc.toFixed(2)}.`),
      h("a", { class: "tiny", href: "#/method" }, "How this was tested"));
    const cta = session.mode === "replay" ? null : h("a", { class: "tile cream p-half cta", href: "#/summary" },
      label("For the audiologist", null),
      h("div", { class: "row spread", style: { alignItems: "end" } }, h("div", { class: "serif", style: { fontSize: "1.7rem", lineHeight: "1.05" } }, "Clinician summary"), h("span", { class: "arrow-btn" }, icon("arrow"))));
    fill(panel, lead, ring, knows, revealTile(), context, cta);
  }

  // After a replay: the real outcome, the full model's prediction and what it saw.
  function revealTile() {
    if (!replayCase || !revealed) return null;
    const c = replayCase;
    return h("section", { class: "tile reveal" },
      h("div", { class: "tile-head" }, label("The real patient"), chip(c.responded ? "responded" : "did not respond", c.responded ? "yes" : "")),
      h("p", { class: "small muted", style: { margin: "0 0 10px" } }, `What the full model also saw: audiogram ${AUDIOGRAM_TEXT[c.audiogram]}, hearing threshold ${Math.round(c.pta)} dB in the tinnitus ear, tinnitus pitch ${c.pitch}, loudness ${Math.round(c.loudness)} dB, matched with a ${c.match === "tone" ? "pure tone" : "noise band"}.`),
      audiogramChart([
        { label: "Tinnitus ear", color: "var(--reduced)", points: FREQS.map((f, i) => ({ frequency: f, value: c.tin[i] })) },
        { label: "Other ear", color: "var(--full)", dashed: true, points: FREQS.map((f, i) => ({ frequency: f, value: c.oth[i] })) },
      ], { height: 200 }));
  }

  // ---------- Asking ----------
  function showReplies(q) {
    pending = q;
    fill(replies);
    requestAnimationFrame(scrollDown);
    if (!q) return;
    if (q.kind === "number") {
      const box = h("input", { type: "number", min: q.min, max: q.max, inputmode: "numeric", "aria-label": q.id === "age" ? "Age" : "THI score", placeholder: q.id === "age" ? "Age" : "0-100",
        onkeydown: (e) => { if (e.key === "Enter") ok.click(); } });
      const ok = h("button", { class: "reply go", type: "button", onclick: () => {
        const v = Number(box.value);
        if (box.value === "" || !(v >= q.min && v <= q.max)) { box.focus(); box.setCustomValidity?.(`Enter a number from ${q.min} to ${q.max}`); box.reportValidity?.(); return; }
        submit(q, Math.round(v));
      } }, "OK");
      fill(replies, h("div", { class: "age-input" }, box, ok), q.id === "age" ? null : h("button", { class: "reply unsure", type: "button", onclick: () => submit(q, "unsure") }, "Not sure"));
      setTimeout(() => box.focus(), 50);
      return;
    }
    if (q.kind === "text") {
      fill(replies, h("button", { class: "reply unsure", type: "button", onclick: () => submit(q, { skipped: true }, "Skip") }, "Skip, just ask me"));
      input.placeholder = "Describe your tinnitus in your own words...";
      setTimeout(() => input.focus(), 50);
      return;
    }
    input.placeholder = "Type an answer, or pick one below...";
    if (q.kind === "multi") {
      const chosen = new Set();
      const done = h("button", { class: "reply go", type: "button", disabled: true, onclick: () => submit(q, [...chosen]) }, "Done");
      const buttons = q.options.map((o) => h("button", { class: "reply", type: "button", "aria-pressed": "false", onclick: (e) => {
        if (chosen.has(o.id)) chosen.delete(o.id);
        else chosen.add(o.id);
        e.currentTarget.setAttribute("aria-pressed", String(chosen.has(o.id)));
        done.disabled = !chosen.size;
      } }, o.label));
      fill(replies, buttons, h("button", { class: "reply", type: "button", onclick: () => submit(q, [q.none.id]) }, q.none.label), done);
      return;
    }
    const extra = I.isThi(q.id)
      ? h("button", { class: "reply unsure", type: "button", onclick: () => skipQuestionnaire() }, icon("skip"), "Skip the rest of the questionnaire")
      : h("button", { class: "reply unsure", type: "button", onclick: () => submit(q, "unsure") }, "Not sure");
    fill(replies, q.options.map((o) => h("button", { class: "reply", type: "button", onclick: () => submit(q, o.id) }, o.label)), extra);
  }

  async function ask(step) {
    const q = step.question;
    const why = session.mode === "replay" ? null : whyBox(step);
    const head = I.isThi(q.id) ? h("div", { class: "label", style: { marginBottom: "6px", color: "var(--signal-ink)" } }, `Questionnaire · THI item ${q.n}`) : null;
    const text = questionText(q);
    await say(text, { node: h("div", {}, head, h("div", {}, text), why) });
    if (disposed) return;
    refresh(q.id);
    if (session.mode === "replay") return replayAnswer(q);
    showReplies(q);
  }

  function questionText(q) {
    if (session.mode === "replay") return REPLAY_TEXT[q.id] ?? q.text;
    if (q.id === "age" && !session.order.some((k) => k !== "safety" && k !== "story")) return "Let's start with the basics. How old are you?";
    return q.text;
  }

  function whyBox(step) {
    const w = step.why;
    if (!w) return null;
    const left = I.candidates(session, models).length;
    const move = Math.abs(w.high - w.low) >= 0.02
      ? `Depending on the answer, my estimate could land anywhere from ${pct(w.low)} to ${pct(w.high)}.`
      : "This answer won't move my estimate much, but it's still the most useful question left.";
    const reason = step.question.id === "age"
      ? "I always start with age: it's quick and it moves the estimate a lot."
      : w.minimum
        ? `My answer is nearly settled, but I never estimate the questionnaire from fewer than ${I.RULES.minThiItems} of its answers.`
        : `Of the ${left} questions I could ask now, this one is the most likely to settle the answer.`;
    return h("details", { class: "why" },
      h("summary", {}, icon("spark"), "Why this question?"),
      h("div", { class: "why-box" },
        h("p", { style: { margin: 0 } }, `${move} ${reason}`),
        I.isThi(step.question.id) ? h("p", { style: { margin: "8px 0 0" } }, "Questionnaire items come in the order that predicts the rest best, learned from 123 patients who answered all 25. The items I skip are estimated, with a range.") : null));
  }

  // ---------- Answering ----------
  async function submit(q, value, shown) {
    if (busy) return;
    busy = true;
    showReplies(null);
    const before = session.story ? I.predict(session, models).mean : null;
    if (q.id === "story") {
      if (value.skipped) {
        me(shown ?? "Skip");
        session = I.answer(session, "story", { skipped: true });
      } else if ((await readStory(value.text)) === "crisis") {
        save();
        busy = false;
        return;
      }
    } else {
      me(shown ?? shownAnswer(q, value));
      session = I.answer(session, q.id, value, session.mode === "replay" ? "replay" : "chat");
    }
    save();
    await reflect(q, value, before);
    busy = false;
    await advance();
  }

  function shownAnswer(q, value) {
    if (q.id !== "safety") return I.answerText(q.id, value, models);
    return value.map((id) => [...q.options, q.none].find((o) => o.id === id)?.label ?? id).join("; ");
  }

  async function reflect(q, value, before) {
    if (q.id === "safety") {
      const chosen = value.filter((v) => v !== "none");
      if (!chosen.length) return say("Thanks. Nothing there needs urgent care.");
      for (const f of RED_FLAG_QUESTIONS.filter((x) => chosen.includes(x.id))) await say(f.advice, { node: banner(f.level, LEVELS[f.level].title, f.advice, f.ref) });
      return;
    }
    if (before == null || q.id === "story" || value === "unsure" || (session.mode === "replay" && fast)) return;
    const after = I.predict(session, models).mean;
    if (Math.abs(after - before) >= 0.08) {
      await say(`${OPENERS[session.order.length % OPENERS.length]} That moves my estimate ${after > before ? "up" : "down"}: ${pct(before)} → ${pct(after)}.`);
    }
    if (q.id === "age" && I.summarize(session, models).outOfRange) {
      await say(`Just so you know: the patients I learned from were ${response.population.age_range.join(" to ")} years old, so treat my estimate with extra caution.`);
    }
  }

  async function readStory(text) {
    me(text);
    const res = understand(text, { expecting: I.STORY_QUESTION });
    session = I.answer(session, "story", { text });
    if (res.crisis) {
      await crisis();
      return "crisis";
    }
    for (const id of res.flags) {
      const f = RED_FLAG_QUESTIONS.find((x) => x.id === id);
      await say(f.advice, { node: banner(f.level, LEVELS[f.level].title, `You mentioned something that sounds like this. ${f.advice}`, f.ref) });
    }
    const found = Object.entries(res.answers).filter(([id]) => ["age", "side", "duration", "thi_total"].includes(id));
    if (!found.length) return say("Thanks for describing it. I'll ask about the details one at a time.");
    session = I.prefill(session, Object.fromEntries(found));
    await say("Thanks, that's really helpful. Here's what I picked up. I won't ask about these again (use undo if I got something wrong):", { found: found.map(([id, v]) => foundText(id, v)) });
  }

  const foundText = (id, v) => `${I.SHORT[id]}: ${I.answerText(id, v, models)}`;

  async function crisis() {
    await say("I'm really sorry you're going through this.", { node: banner("emergency", "Please talk to someone now",
      "In the US, call or text 988 (Suicide & Crisis Lifeline). Elsewhere, call your local emergency number. Tinnitus can be very distressing, and help is available.", "NICE 1.2.1") });
    fill(replies, h("button", { class: "reply", type: "button", onclick: () => advance() }, "I'm safe, continue"));
  }

  async function skipQuestionnaire() {
    if (busy) return;
    busy = true;
    showReplies(null);
    me("Skip the rest of the questionnaire");
    session = I.skipThi(session);
    save();
    await say("No problem. I'll estimate the rest of the questionnaire from your answers so far. That leaves my range a bit wider.");
    busy = false;
    await advance();
  }

  // Typed messages: an answer to the current question, more details, or both.
  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    input.style.height = "auto";
    sendBtn.disabled = true;
    const q = pending;
    if (q?.id === "story") return submit(q, { text });
    const res = understand(text, { expecting: q && q.kind !== "number" ? q : null });
    if (res.crisis) {
      me(text);
      return crisis();
    }
    let value = res.expected;
    if (q?.kind === "number") {
      const n = Number(text.replace(/[^\d.]/g, ""));
      value = q.id === "age" ? res.answers.age ?? (n >= q.min && n <= q.max ? Math.round(n) : null) : res.answers.thi_total ?? (text.trim() !== "" && n >= 0 && n <= 100 ? Math.round(n) : null);
    }
    if (q?.id === "safety" && value != null && !Array.isArray(value)) value = value === "no" || value === "unsure" ? ["none"] : null;
    if (q && I.isThi(q.id) && value === "unsure") {
      me(text);
      await say("The questionnaire only has yes, sometimes or no. Pick the closest, or skip the rest of it.");
      return showReplies(q);
    }
    const extra = Object.entries(res.answers).filter(([id]) => id !== q?.id && (id === "thi_total" ? session.thiTotal == null : (["age", "side", "duration"].includes(id) && !(id in session.answers))));
    if (q && value != null) {
      if (extra.length) session = I.prefill(session, Object.fromEntries(extra), "chat");
      await submit(q, value, text);
      if (extra.length) await say("I also noted:", { found: extra.map(([id, v]) => foundText(id, v)) });
      return;
    }
    me(text);
    if (extra.length) {
      session = I.prefill(session, Object.fromEntries(extra), "chat");
      save();
      await say("Thanks, I noted that:", { found: extra.map(([id, v]) => foundText(id, v)) });
      return advance();
    }
    await say(q ? "Sorry, I didn't quite catch that. Could you pick one of the options below, or say it another way?" : "Thanks! Use the buttons below to carry on.");
    showReplies(q);
  }

  async function doUndo() {
    if (busy || !session.order.length || session.mode === "replay") return;
    const id = session.order.at(-1);
    session = I.undo(session);
    save();
    addMessage({ from: "note", text: `Undid: ${I.SHORT[id] ?? (I.isThi(id) ? `THI item ${I.itemIndex(id) + 1}` : id)}.` });
    await advance();
  }

  function restart() {
    if (session?.order.length > 2 && session.mode !== "replay" && !confirm("Start a new interview? Your current answers will be cleared.")) return;
    store.set("intake", null);
    store.set("intakeLog", null);
    location.hash = `#/interview?new=${Date.now()}`;
  }

  // ---------- The flow ----------
  let introduced = false;
  async function advance() {
    if (disposed) return;
    const step = I.plan(session, models);
    if (step.phase === "stop") {
      session = I.stopInterview(session, step);
      save();
      const skipped = step.remaining?.length ?? 0;
      const sum = I.summarize(session, models);
      if (step.reason === "settled") {
        const left = session.mode === "replay" ? `${skipped} question${skipped === 1 ? "" : "s"}` : thiLeft(sum, skipped);
        await say(`I'm now ${pct(step.prediction.settled)} sure that more questions wouldn't change my answer, so I'll stop here${skipped ? ` and skip ${left}` : ""}.`);
      }
      return finish();
    }
    refresh(step.question?.id ?? null);
    if (step.phase === "safety" && !introduced) {
      introduced = true;
      await say("Hi, I'm NOVA-T. I estimate whether sound therapy is likely to help someone's tinnitus, using only things you can tell me: no hearing test needed.");
      await say("I ask the most useful question each time and stop as soon as more answers wouldn't change my answer. This is a science fair prototype, not medical advice, and your answers stay on this device.");
    }
    if (step.phase === "emergency") {
      await say("Please stop here and get help now. The interview can wait.");
      fill(replies, h("button", { class: "reply", type: "button", onclick: restart }, "Start again"));
      return;
    }
    // "done" straight away means a finished interview was reopened; after extra questions, give the updated answer.
    if (step.phase === "done") return finish(!session.more);
    return ask(step);
  }

  function thiLeft(sum, skipped) {
    const items = 25 - sum.itemsAnswered;
    const others = skipped - (session.thiSkipped || sum.thiTotal != null ? 0 : 1);
    if (sum.thiTotal != null || session.thiSkipped) return `${skipped} question${skipped === 1 ? "" : "s"}`;
    return [items ? `${items} questionnaire item${items === 1 ? "" : "s"}` : null, others > 0 ? `${others} other question${others === 1 ? "" : "s"}` : null].filter(Boolean).join(" and ");
  }

  async function finish(quiet = false) {
    showReplies(null);
    const sum = refresh(null);
    if (session.mode === "replay") return reveal(sum);
    session = { ...session, finished: session.finished ?? new Date().toISOString() };
    save();
    const p = sum.prediction;
    const v = VERDICTS[p.leading];
    if (!quiet) {
      const lead = p.leading === "uncertain"
        ? `My answer: I can't tell. My estimate is ${pct(p.mean)}, but it could be anywhere from ${pct(p.lo)} to ${pct(p.hi)}, and the versions of my model disagree about which side of 50% it falls.`
        : `My answer: ${v.label.toLowerCase()} from sound therapy. My estimate is ${pct(p.mean)} (likely between ${pct(p.lo)} and ${pct(p.hi)}), and at least 9 in 10 versions of my model agree.`;
      await say(lead);
      const total = sum.thiTotal ?? null;
      const thiWords = total != null ? `a THI score of ${total} (${T.grade(total).label.toLowerCase()} handicap)` : `a THI score of about ${Math.round(sum.thiEstimate.mean)}`;
      await say(`That's based on ${[sum.inputs.age != null ? `age ${sum.inputs.age}` : null, sum.inputs.duration ? `tinnitus for ${DURATION_TEXT[sum.inputs.duration]}` : null, thiWords].filter(Boolean).join(", ")}. `
        + `I learned from ${response.n} hospital patients; when I gave them a verdict without having trained on them, it was right ${pct(response.evaluation.confidence.reduced.accuracy_decided)} of the time.`);
      if (session.items[4] === 4 || session.items[22] === 4) {
        await say("You said tinnitus makes you feel desperate or unable to cope.", { node: banner("consider", "You don't have to manage this alone",
          "Please tell your doctor or audiologist how much it is affecting you; there is help for the distress tinnitus causes. If you ever have thoughts of harming yourself, call or text 988 (US) or your local emergency number.", "NICE 1.2.1, 1.5.4") });
      }
    }
    const more = I.candidates(session, models).length && !session.more;
    fill(replies,
      h("a", { class: "reply go", href: "#/summary" }, "Open the clinician summary"),
      more ? h("button", { class: "reply", type: "button", onclick: () => { session = { ...session, more: true, thiSkipped: false }; save(); advance(); } }, "Answer the skipped questions anyway") : null,
      h("a", { class: "reply", href: `#/interview?replay=${Date.now()}` }, "Replay a real patient"),
      h("button", { class: "reply", type: "button", onclick: restart }, "Start again"));
  }

  // ---------- Replay a real patient from the study ----------
  async function startReplay() {
    const cases = response.patients;
    const asked = Number(params.get("case"));
    const c = cases.find((p) => p.id === asked) ?? cases[Math.floor(Math.random() * cases.length)];
    replayCase = c;
    session = I.createSession("replay", { caseId: c.id, fold: c.fold });
    composer.hidden = true;
    refresh(null);
    await say(`Replaying patient ${c.id} of ${cases.length} from the study, with their real answers. I'm using the version of me that never trained on this patient, and their real outcome stays hidden until the end.`);
    fill(replies, h("button", { class: "reply", type: "button", onclick: () => { fast = true; } }, "Skip to the end"));
    await advance();
  }

  async function replayAnswer(q) {
    await sleep(fast || reduceMotion() ? 0 : 450);
    const c = replayCase;
    const value = { age: c.age, duration: c.duration, side: c.side, thi_total: c.thi }[q.id];
    const before = I.predict(session, models).mean;
    me(q.id === "thi_total" ? `${value} (${T.grade(value).label.toLowerCase()} handicap)` : I.answerText(q.id, value, models), "their answer");
    session = I.answer(session, q.id, value, "replay");
    await reflect(q, value, before);
    await advance();
  }

  async function reveal(sum) {
    const c = replayCase;
    const p = sum.prediction;
    const asked = sum.asked;
    await say(`Done after ${asked} of 4 questions. My answer: ${VERDICTS[p.leading].label.toLowerCase()} (${pct(p.mean)}, likely ${pct(p.lo)}-${pct(p.hi)}).`);
    revealed = true;
    refresh(null);
    const right = p.leading === "uncertain" ? null : (p.leading === "likely") === (c.responded === 1);
    const card = h("div", { class: "stack", style: { "--stack": "10px" } },
      h("div", {}, "Now the reveal. After 7 days of sound masking, this patient ", h("b", {}, c.responded ? "responded" : "did not respond"), c.responded ? ": their THI improved by 7 points or more." : ": their THI improved by less than 7 points."),
      h("div", { class: "compare" },
        compareRow("NOVA-T (reduced)", `${asked} questions`, p.mean, p.leading, "var(--reduced)"),
        compareRow("Full model", "23 characteristics", c.full.mean, c.full.verdict, "var(--full)")),
      h("div", { class: "row" }, chip(right == null ? "NOVA-T didn't pick a side" : right ? "NOVA-T was right" : "NOVA-T was wrong this time", right ? "yes" : right === false ? "signal" : "")));
    await say("Now the reveal.", { node: card });
    await say(right == null
      ? `When NOVA-T can't tell, it says so. Across all ${response.n} patients, the ones it couldn't call really were close to a coin flip.`
      : right ? `Across all ${response.n} patients, NOVA-T's verdicts were right ${pct(response.evaluation.confidence.reduced.accuracy_decided)} of the time. The full clinical model was right ${pct(response.evaluation.confidence.full.accuracy_decided)} of the time, but gave fewer verdicts.`
        : `It happens: across all ${response.n} patients its verdicts were right ${pct(response.evaluation.confidence.reduced.accuracy_decided)} of the time, not always. That's why it reports a range and a verdict only when it's confident.`);
    fill(replies,
      h("a", { class: "reply go", href: `#/interview?replay=${Date.now()}` }, "Replay another patient"),
      h("a", { class: "reply", href: `#/patients?p=${c.id}` }, "See this patient in the data"),
      h("a", { class: "reply", href: `#/interview?new=${Date.now()}` }, "Start my own interview"));
  }

  function compareRow(name, sub, mean, verdict, color) {
    return h("div", { class: "compare-row" },
      h("i", { class: "sw", style: { background: color } }),
      h("div", {}, h("b", {}, name), h("div", { class: "tiny faint" }, sub)),
      h("div", { class: "mono" }, pct(mean)),
      h("div", { class: "small" }, VERDICTS[verdict].short));
  }

  // ---------- Start ----------
  if (wantsReplay) {
    startReplay();
  } else {
    for (const m of log) addMessage(m, false);
    if (session.finished && !session.more) {
      finish(log.length > 0);
    } else {
      if (log.length) addMessage({ from: "note", text: "Welcome back. Carrying on where you left off." }, false);
      introduced = log.length > 0;
      advance();
    }
  }
  return () => {
    disposed = true;
  };
}
