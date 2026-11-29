// The interview: a chat on the left, the live profile on the right.
// The engine (lib/interview.js) decides what to ask; this page talks, listens and draws.

import { audiogramChart, predictedPoints, ringGauge, typeBars } from "../charts.js";
import { CLINICAL_QUESTIONS } from "../lib/clinical.js";
import {
  SHORT_LABELS, answer, answerText, createSession, plan, prefill, question, stopAdaptive, summarize, undo,
} from "../lib/interview.js";
import { understand } from "../lib/nlu.js";
import { RED_FLAG_QUESTIONS, LEVELS } from "../lib/redflags.js";
import { entropy, measuredIndicators, observations, posterior } from "../lib/types.js";
import { allModels, replayCases } from "../models.js";
import * as store from "../store.js";
import { banner, chip, fill, h, icon, label, pct, sleep, typeColor } from "../ui.js";

const OPENERS = ["Got it.", "Thanks.", "Noted.", "OK.", "Thank you."];
const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export async function render(root) {
  const models = await allModels();
  const { types } = models;
  const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
  let disposed = false;
  let busy = false;
  let pending = null; // the question currently waiting for an answer
  let replayCase = null;
  let fast = false;

  let session = store.get("interview");
  if (!session || session.version !== 2 || params.has("new") || params.has("replay") || session.mode === "replay") session = createSession(params.has("replay") ? "replay" : "patient");
  let log = session.mode === "replay" ? [] : store.get("interviewLog") ?? [];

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
  const chat = h("section", { class: "tile chat-tile", "aria-label": "Interview" },
    h("div", { class: "chat-head" },
      h("div", { class: "avatar" }, icon("wave")),
      h("div", { class: "who" }, h("b", {}, "NOVA-T"), h("span", { class: "tiny faint" }, h("i", { class: "status-dot" }), session.mode === "replay" ? "Replaying a real survey participant" : "Adaptive interview · runs on this device")),
      h("div", { class: "actions" }, undoBtn,
        h("button", { class: "icon-btn", type: "button", title: "Replay a real case", "aria-label": "Replay a real survey participant", onclick: () => { location.hash = "#/interview?replay=1"; } }, icon("replay")),
        h("button", { class: "icon-btn", type: "button", title: "Start again", "aria-label": "Start again", onclick: restart }, icon("restart")))),
    messages, replies, composer);
  const panel = h("aside", { class: "panel", "aria-label": "Live profile" });
  const layout = h("div", { class: "interview", "data-view": "chat" }, chat, panel);
  const switcher = h("div", { class: "view-switch tabs" },
    ...[["chat", "Chat"], ["profile", "Live profile"]].map(([id, text]) => h("button", { "aria-selected": String(id === "chat"), onclick: (e) => {
      layout.dataset.view = id;
      for (const b of e.target.parentElement.children) b.setAttribute("aria-selected", String(b === e.target));
    } }, text)));
  root.append(ticker, switcher, layout);

  // ---------- Messages ----------
  function scrollDown() {
    messages.scrollTop = messages.scrollHeight;
  }

  function addMessage(m, save = true) {
    const el = h("div", { class: `msg ${m.from}` },
      h("div", { class: "bubble" }, m.node ?? m.text),
      m.found?.length ? h("div", { class: "found" }, m.found.map((f) => chip(f))) : null,
      m.meta ? h("div", { class: "meta" }, m.meta) : null);
    messages.append(el);
    if (save && session.mode !== "replay") {
      log.push({ from: m.from, text: m.text ?? m.node?.textContent ?? "", meta: m.meta, found: m.found });
      store.set("interviewLog", log);
    }
    scrollDown();
    return el;
  }

  async function say(text, extra = {}) {
    if (disposed) return null;
    const wait = fast || reduceMotion() ? 0 : Math.min(900, 280 + String(text ?? "").length * 6);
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
    if (session.mode !== "replay") store.set("interview", session);
  }

  function refresh(current = null) {
    const sum = summarize(session, { ...models, hearing: session.mode === "replay" ? null : store.get("hearing") });
    drawTicker(sum, current);
    drawPanel(sum, current);
    undoBtn.disabled = !session.order.length || session.mode === "replay";
    return sum;
  }

  function drawTicker(sum, current) {
    const hasData = session.age != null;
    const t = sum.top.type;
    const flag = sum.flags[0];
    fill(ticker,
      item("Session", session.mode === "replay" ? "Replay · holdout" : "Patient", true),
      h("i", { class: "sep" }),
      item("Leading type", hasData ? h("span", {}, h("i", { class: "dot", style: { "--c": typeColor(t) } }), `${t.id} ${t.short} · ${pct(sum.top.p)}`) : "—"),
      item("Hearing loss", sum.loss != null ? `${pct(sum.loss)} · ${sum.lossLevel.label}` : "—"),
      item("Survey questions", `${sum.asked} / ${sum.total}${session.stop ? " · stopped" : ""}`),
      item("Warning flags", flag ? `${sum.flags.length} · ${LEVELS[flag.level].title}` : "None"),
      h("i", { class: "sep" }),
      item("Model", `6 types · ${types.n.toLocaleString()} people`, true),
      current ? item("Now asking", SHORT_LABELS[current] ?? current, true) : null);
  }

  const item = (k, v, optional = false) => h("div", { class: optional ? "optional" : null }, h("span", { class: "k" }, k), h("span", { class: "v" }, v));

  function drawPanel(sum, current) {
    const hasData = session.age != null;
    const t = sum.top.type;
    const lead = h("section", { class: "tile slate p-lead" },
      h("div", { class: "row spread" }, label(sum.pMeasured ? "Leading type · with hearing test" : "Leading type", null),
        h("span", { class: "chip", style: { background: "rgba(255,255,255,0.12)", color: "inherit" } }, h("i", { class: "dot", style: { "--c": typeColor(t) } }), t.id)),
      hasData
        ? h("div", {}, h("div", { class: "type-name" }, t.name), h("p", { class: "small", style: { marginTop: "10px", opacity: 0.85 } }, t.summary))
        : h("div", {}, h("div", { class: "type-name" }, "Listening..."), h("p", { class: "small", style: { marginTop: "10px", opacity: 0.85 } }, "Six types of tinnitus were found in national survey data. Each answer moves the odds.")),
      h("div", { class: "row spread", style: { alignItems: "end" } },
        h("div", { class: "figure" }, hasData ? pct(sum.top.p) : "—", h("small", {}, "likely")),
        h("a", { class: "arrow-btn", href: "#/types", title: "About the six types", "aria-label": "About the six types", style: { background: "var(--on-slate)", color: "var(--slate)" } }, icon("arrow"))));
    const certainty = h("section", { class: "tile p-ring" },
      ringGauge(hasData ? sum.certainty : 0, "certainty", hasData ? pct(sum.certainty) : "—"),
      h("p", { class: "tiny faint", style: { margin: "6px 0 0" } }, `It stops asking at ${pct(types.rule.sure)}`));
    const bars = h("section", { class: "tile" },
      h("div", { class: "tile-head" }, label("All six types"), h("span", { class: "tiny faint" }, "probability")),
      typeBars(types.types, sum.pMeasured ?? sum.p));
    const lossLevel = sum.lossLevel;
    const hearing = h("section", { class: "tile p-half" },
      label("Hearing loss · estimate", "slate"),
      h("div", { class: "figure", style: { margin: "14px 0 6px" } }, sum.loss != null ? pct(sum.loss) : "—"),
      h("p", { class: "small muted" }, sum.loss != null
        ? `${lossLevel.label}. When the model says this, ${pct(lossLevel.observed)} of people really had hearing loss on a hearing test.`
        : "Needs your age first."),
      sum.measured ? h("p", { class: "tiny" }, chip(`Measured: ${sum.measured.hl_grade} loss, ${sum.measured.hf_grade} high pitches`, "done")) : null);
    const audio = h("section", { class: "tile p-half" },
      label("Expected audiogram", "slate"),
      hasData ? audiogramChart([
        { label: "Expected from answers", color: "var(--slate-ink)", kind: "predicted", points: predictedPoints(sum.audiogram) },
        ...(replayCase?.revealed ? [{ label: "Measured (hidden until the end)", color: "var(--signal)", points: replayCase.points }] : []),
      ], { height: 220, compact: true }) : h("p", { class: "empty", style: { marginTop: "12px" } }, "Appears once there are answers."));
    const dots = h("div", { class: "dots" }, sum.status.filter((x) => x.state !== "n/a").map((x) => {
      const cls = x.id === current ? "current" : x.state === "answered" && x.source === "story" ? "story" : x.state;
      return h("i", { class: cls, title: `${SHORT_LABELS[x.id] ?? x.id}: ${x.id === current ? "asking now" : { answered: "answered", unsure: "not sure", skipped: "skipped, not needed", pending: "not asked yet" }[x.state]}` });
    }));
    const questions = h("section", { class: "tile" },
      h("div", { class: "tile-head" }, label("Survey questions"), h("span", { class: "mono small" }, `${sum.asked} of ${sum.total} asked`)),
      dots,
      h("div", { class: "legend", style: { marginTop: "12px" } },
        h("span", {}, h("i", { class: "answered" }), "answered"), h("span", {}, h("i", { class: "story" }), "from your description"),
        h("span", {}, h("i", { class: "skipped" }), "skipped: wouldn't change the result"), h("span", {}, h("i"), "not asked yet")));
    const findings = h("section", { class: "tile" },
      h("div", { class: "tile-head" }, label("Clinical features & flags"), h("span", { class: "tiny faint" }, "rules, not AI")),
      sum.flags.length || sum.clinical.features.length
        ? h("div", { class: "features" },
          sum.flags.map((f) => h("div", { class: `feature flag ${f.level}` }, icon(f.level === "emergency" || f.level === "urgent" ? "alert" : "flag"),
            h("div", {}, h("b", {}, f.title), h("span", { class: "small muted" }, f.advice), f.ref ? h("div", { class: "ref" }, f.ref) : null))),
          sum.clinical.features.map((f) => h("div", { class: "feature" }, icon("check"),
            h("div", {}, h("b", {}, f.title), f.ref ? h("div", { class: "ref" }, f.ref) : null))))
        : h("p", { class: "empty" }, session.mode === "replay" ? "Survey participants weren't asked the clinical questions." : "These appear after the survey questions."));
    const cta = h("a", { class: "tile cream row spread", href: "#/summary", style: { textDecoration: "none", alignItems: "end" } },
      h("div", {}, label("For your audiologist", null), h("div", { class: "serif", style: { fontSize: "1.9rem", lineHeight: "1.05", marginTop: "10px" } }, "Clinician summary")),
      h("span", { class: "arrow-btn" }, icon("arrow")));
    fill(panel, lead, certainty, bars, hearing, audio, questions, findings, session.mode === "replay" ? null : cta);
  }

  // ---------- Asking ----------
  function showReplies(q) {
    pending = q;
    fill(replies);
    requestAnimationFrame(scrollDown);
    if (!q) return;
    if (q.kind === "number") {
      const box = h("input", { type: "number", min: q.min, max: q.max, inputmode: "numeric", "aria-label": "Your age", placeholder: "Age",
        onkeydown: (e) => { if (e.key === "Enter") ok.click(); } });
      const ok = h("button", { class: "reply go", type: "button", onclick: () => {
        const v = Number(box.value);
        if (!(v >= q.min && v <= q.max)) { box.focus(); box.setCustomValidity?.("Enter an age from 18 to 110"); box.reportValidity?.(); return; }
        submit(q, Math.round(v));
      } }, "OK");
      fill(replies, h("div", { class: "age-input", style: { padding: 0 } }, box, ok));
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
      fill(replies, buttons, q.none ? h("button", { class: "reply", type: "button", onclick: () => submit(q, [q.none.id]) }, q.none.label) : null, done);
      return;
    }
    fill(replies, q.options.map((o) => h("button", { class: "reply", type: "button", onclick: () => submit(q, o.id) }, o.label)),
      q.id === "safety" ? null : h("button", { class: "reply unsure", type: "button", onclick: () => submit(q, "unsure") }, "Not sure"));
  }

  async function ask(step) {
    const q = step.question;
    let why = null;
    if (step.phase === "adaptive") why = whyBox(step);
    const node = h("div", {}, h("div", {}, q.text), why);
    if (q.try) node.prepend(h("div", { class: "label", style: { marginBottom: "6px", color: "var(--signal-ink)" } }, "Try it now"));
    await say(q.text, { node });
    if (disposed) return;
    refresh(q.id);
    if (session.mode === "replay") return replayAnswer(q);
    showReplies(q);
  }

  function whyBox(step) {
    const { why, gain, p } = step;
    const A = types.types[why.a];
    const B = types.types[why.b];
    const label = question(step.question.id).options.find((o) => o.id === why.option)?.label ?? why.option;
    const row = (t, share) => [h("span", { class: "tiny", style: { display: "flex", alignItems: "center", gap: "6px" } }, h("i", { class: "dot", style: { width: "8px", height: "8px", borderRadius: "2px", background: typeColor(t), display: "inline-block" } }), t.short),
      h("div", { class: "track hatched" }, h("i", { style: { width: `${share * 100}%`, "--c": typeColor(t) } })), h("span", { class: "mono tiny" }, pct(share))];
    return h("details", { class: "why" },
      h("summary", {}, icon("spark"), "Why this question?"),
      h("div", { class: "why-box" },
        h("div", {}, `My top guesses are ${A.short} (${pct(p[why.a])}) and ${B.short} (${pct(p[why.b])}). People in those groups answer this differently, for example "${label}":`),
        h("div", { class: "cmp" }, row(A, why.pa), row(B, why.pb)),
        h("div", { style: { marginTop: "10px" } }, `Of the questions left, this one is expected to tell me the most: ${gain.toFixed(2)} bits, out of ${entropy(p).toFixed(2)} bits of uncertainty left.`)));
  }

  // ---------- Answering ----------
  async function submit(q, value, shown) {
    if (busy) return;
    busy = true;
    showReplies(null);
    const before = session.age != null ? posterior(types, observations(types, { age: session.age, answers: session.answers })) : null;
    if (q.id === "story") {
      if (value.skipped) {
        me(shown ?? "Skip");
        session = answer(session, "story", { skipped: true });
      } else if ((await readStory(value.text)) === "crisis") {
        save();
        busy = false;
        return;
      }
    } else {
      me(shown ?? answerText(q.id, value));
      session = answer(session, q.id, value, session.mode === "replay" ? "replay" : "chat");
    }
    save();
    await reflect(q, value, before);
    busy = false;
    await advance();
  }

  async function reflect(q, value, before) {
    if (q.id === "safety") {
      const chosen = value.filter((v) => v !== "none");
      if (!chosen.length) return say("Thanks. Nothing there needs urgent care.");
      const flags = RED_FLAG_QUESTIONS.filter((f) => chosen.includes(f.id));
      for (const f of flags) await say(f.advice, { node: banner(f.level, LEVELS[f.level].title, f.advice, f.ref) });
      return;
    }
    if (!before || !SHORT_LABELS[q.id] || CLINICAL_QUESTIONS.some((c) => c.id === q.id) || value === "unsure") return;
    const after = posterior(types, observations(types, { age: session.age, answers: session.answers }));
    const deltas = after.map((v, k) => ({ k, d: v - before[k] })).sort((a, b) => b.d - a.d);
    const up = deltas[0];
    if (session.mode === "replay" && fast) return;
    if (up.d >= 0.08) {
      const t = types.types[up.k];
      await say(`${OPENERS[session.order.length % OPENERS.length]} That makes "${t.name}" more likely (${pct(before[up.k])} → ${pct(after[up.k])}).`);
    }
  }

  async function readStory(text) {
    me(text);
    const res = understand(text);
    session = answer(session, "story", { text });
    if (res.crisis) {
      await crisis();
      return "crisis";
    }
    for (const id of res.flags) {
      const f = RED_FLAG_QUESTIONS.find((x) => x.id === id);
      await say(f.advice, { node: banner(f.level, LEVELS[f.level].title, `You mentioned something that sounds like this. ${f.advice}`, f.ref) });
    }
    const found = Object.entries(res.answers).filter(([id]) => question(id) || id === "age");
    if (!found.length) return say("Thanks for describing it. I'll ask about the details one at a time.");
    session = prefill(session, Object.fromEntries(found));
    await say(`Thanks, that's really helpful. Here's what I picked up. I won't ask about these again (use undo if I got something wrong):`,
      { found: found.map(([id, v]) => `${SHORT_LABELS[id] ?? id}: ${answerText(id, v)}`) });
  }

  async function crisis() {
    await say("I'm really sorry you're going through this.", { node: banner("emergency", "Please talk to someone now",
      "In the US, call or text 988 (Suicide & Crisis Lifeline). Elsewhere, call your local emergency number. Tinnitus can be very distressing, and help is available.", "NICE 1.2.1") });
    fill(replies, h("button", { class: "reply", type: "button", onclick: () => advance() }, "I'm safe, continue"));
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
    if (q?.kind === "number") value = res.answers.age ?? (Number(text) >= q.min && Number(text) <= q.max ? Math.round(Number(text)) : null);
    if (q?.id === "safety" && value != null && !Array.isArray(value)) value = value === "no" || value === "unsure" ? ["none"] : null;
    const extra = Object.entries(res.answers).filter(([id]) => id !== q?.id && (id === "age" ? session.age == null : !(id in session.answers) && question(id)));
    if (q && value != null) {
      if (extra.length) session = prefill(session, Object.fromEntries(extra));
      await submit(q, value, `${text}`);
      if (extra.length) await say("I also noted:", { found: extra.map(([id, v]) => `${SHORT_LABELS[id] ?? id}: ${answerText(id, v)}`) });
      return;
    }
    me(text);
    if (extra.length) {
      session = prefill(session, Object.fromEntries(extra));
      save();
      await say("Thanks, I noted that:", { found: extra.map(([id, v]) => `${SHORT_LABELS[id] ?? id}: ${answerText(id, v)}`) });
      return advance();
    }
    await say(q ? "Sorry, I didn't quite catch that. Could you pick one of the options below, or say it another way?" : "Thanks! Use the buttons below to carry on.");
    showReplies(q);
  }

  async function doUndo() {
    if (busy || !session.order.length) return;
    const id = session.order.at(-1);
    session = undo(session);
    save();
    addMessage({ from: "note", text: `Undid: ${SHORT_LABELS[id] ?? id}.` });
    await advance();
  }

  function restart() {
    if (session.order.length && session.mode !== "replay" && !confirm("Start a new interview? Your current answers will be cleared.")) return;
    store.set("interview", null);
    store.set("interviewLog", null);
    location.hash = `#/interview?new=${Date.now()}`;
  }

  // ---------- The flow ----------
  let introduced = false;
  async function advance() {
    if (disposed) return;
    const step = plan(session, models);
    if (step.phase === "adaptive-stop") {
      session = stopAdaptive(session, step);
      save();
      const t = types.types[step.p.indexOf(Math.max(...step.p))];
      const n = step.remaining.length;
      await say(step.reason === "sure"
        ? `I'm now ${pct(Math.max(...step.p))} sure your answers fit "${t.name}". The other ${n} survey question${n === 1 ? "" : "s"} wouldn't change that, so I'll skip ${n === 1 ? "it" : "them"}.`
        : step.reason === "no-gain"
          ? `Your profile is mostly "${t.name}" (${pct(Math.max(...step.p))}). None of the ${n} remaining survey questions would tell me much more, so I'll skip them.`
          : `That's all the survey questions. Your profile is mostly "${t.name}" (${pct(Math.max(...step.p))}).`);
      if (session.mode !== "replay") await say("Now a few questions about what your tinnitus is like. These follow clinical guidelines (NICE) and published criteria rather than the AI model, so they can pick up things a doctor should check.");
      return advance();
    }
    refresh(step.question?.id ?? null);
    if (step.phase === "safety" && !introduced) {
      introduced = true;
      await say("Hi, I'm NOVA-T. I'll ask about your hearing and your tinnitus, one question at a time. I pick each question to learn the most about which type of tinnitus you have, and I stop as soon as I'm sure, so it's usually short.");
      await say("This is a science fair prototype, not a diagnosis. Your answers stay on this device.");
    }
    if (step.phase === "emergency") {
      await say("Please stop here and get help now. The interview can wait.");
      fill(replies, h("button", { class: "reply", type: "button", onclick: restart }, "Start again"));
      return;
    }
    if (step.phase === "done") return finish();
    return ask(step);
  }

  async function finish(quiet = false) {
    showReplies(null);
    const sum = refresh(null);
    if (session.mode === "replay") return reveal(sum);
    session = { ...session, finished: session.finished ?? new Date().toISOString() };
    save();
    const t = sum.top.type;
    const skipped = sum.status.filter((x) => x.state === "skipped").length;
    if (!quiet) {
      await say(`That's everything. Your answers fit "${t.name}" best (${pct(sum.top.p)}). ${t.summary}`);
      if (sum.loss != null) await say(`The chance of measurable hearing loss is about ${pct(sum.loss)} (${sum.lossLevel.label.toLowerCase()}). A hearing test would settle it, and it also sharpens the type.`);
      await say(`I asked ${sum.asked} survey questions and skipped ${skipped} that wouldn't have changed the result${sum.clinical.features.length ? `, and found ${sum.clinical.features.length} clinical feature${sum.clinical.features.length === 1 ? "" : "s"} worth mentioning` : ""}.`);
    }
    fill(replies,
      h("a", { class: "reply go", href: "#/summary" }, "Open the clinician summary"),
      h("a", { class: "reply", href: "#/measure" }, "Refine with a hearing test"),
      skipped ? h("button", { class: "reply", type: "button", onclick: () => { session = { ...session, more: true }; save(); advance(); } }, "Ask me the skipped questions") : null);
  }

  // ---------- Replay a real survey participant ----------
  async function startReplay() {
    const { cases, freqs } = await replayCases();
    const n = Number(params.get("case"));
    const i = Number.isInteger(n) && n >= 0 && n < cases.length ? n : Math.floor(Math.random() * cases.length);
    const c = cases[i];
    const toPoints = (list) => list.map((mean, k) => ({ frequency: freqs[k], mean }));
    replayCase = { index: i, ...c, points: toPoints(c.audiogram.R.map((r, k) => (r + c.audiogram.L[k]) / 2)), revealed: false };
    await say(`Replaying participant #${i + 1} of ${cases.length} from the holdout: real people from the US national survey whom no model ever trained on. I'll answer with their real answers. Their measured audiogram stays hidden until the end.`);
    fill(replies, h("button", { class: "reply", type: "button", onclick: () => { fast = true; } }, "Skip to the end"));
    session = answer(session, "age", c.age, "replay");
    me(`${c.age}`, "their answer");
    await advance();
  }

  async function replayAnswer(q) {
    if (fast || reduceMotion()) await sleep(0);
    else await sleep(500);
    const value = replayCase.answers[q.id] ?? "unsure";
    await submitReplay(q, value);
  }

  async function submitReplay(q, value) {
    const before = posterior(types, observations(types, { age: session.age, answers: session.answers }));
    me(answerText(q.id, value), "their answer");
    session = answer(session, q.id, value, "replay");
    await reflect(q, value, before);
    await advance();
  }

  async function reveal(sum) {
    const c = replayCase;
    const measured = measuredIndicators({ R: c.audiogram.R, L: c.audiogram.L });
    const full = posterior(types, observations(types, { age: c.age, answers: c.answers, measured }));
    const truth = full.indexOf(Math.max(...full));
    const guess = sum.p.indexOf(Math.max(...sum.p));
    const hadLoss = measured.hl_grade !== "normal";
    c.revealed = true;
    refresh(null);
    const T = types.types;
    await say(`Done after ${sum.asked} of ${sum.total} survey questions. My answer: "${T[guess].name}" (${pct(sum.p[guess])} sure).`);
    await say("Now the reveal: their real hearing test, which I never saw.", { node: h("div", { class: "stack", style: { "--stack": "10px" } },
      h("div", {}, "Now the reveal: their real hearing test, which I never saw."),
      h("div", { class: "row" },
        chip(guess === truth ? "Same type as with the hearing test" : `With the hearing test: ${T[truth].short}`, guess === truth ? "done" : "signal"),
        chip(`Measured: ${hadLoss ? `${measured.hl_grade} hearing loss` : "no hearing loss"} (I said ${pct(sum.loss)})`, (sum.loss >= 0.4) === hadLoss ? "done" : "signal")),
      audiogramChart([
        { label: "Expected from answers", color: "var(--slate-ink)", kind: "predicted", points: predictedPoints(sum.audiogram) },
        { label: "Their measured audiogram (average of both ears)", color: "var(--signal)", points: c.points },
      ], { height: 240, compact: true })) });
    await say(guess === truth
      ? "The interview matched the type their full hearing test points to. Across the whole holdout that happens about 79% of the time."
      : "This time the hearing test points to a different type. Across the whole holdout the interview matches about 79% of the time, which is why the app offers a hearing test to refine it.");
    fill(replies,
      h("a", { class: "reply go", href: `#/interview?replay=${Date.now()}` }, "Replay another person"),
      h("a", { class: "reply", href: `#/interview?new=${Date.now()}` }, "Start my own interview"));
  }

  // ---------- Start ----------
  for (const m of log) addMessage(m, false);
  if (session.mode === "replay") {
    composer.hidden = true;
    refresh(null);
    startReplay();
  } else if (session.finished && !session.more) {
    finish(log.length > 0);
  } else {
    if (log.length) addMessage({ from: "note", text: "Welcome back. Carrying on where you left off." }, false);
    introduced = log.length > 0;
    advance();
  }
  return () => {
    disposed = true;
  };
}
