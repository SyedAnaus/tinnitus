// The interview engine: what to ask next and when to stop (pure logic; pages/interview.js does the talking).
//
// Order: safety check -> the person's own description -> the most useful question, one at a time -> stop.
// "Most useful" = the question most likely to settle the final verdict (likely / unlikely to benefit / can't tell).
// NOVA-T stops as soon as it is 95% sure that the remaining questions wouldn't change the verdict, so a clear case
// is short and a borderline one gets every question. Answers given in the person's own words are never asked again.

import { RED_FLAG_QUESTIONS } from "./redflags.js";
import * as R from "./response.js";
import * as T from "./thi.js";

export const STOP_AT = 0.95;
// Fixed in advance for robustness: the THI total is never estimated from fewer than this many of its 25 answers,
// unless the THI couldn't change the verdict anyway. (The questionnaire model came from a different group of
// patients, so a handful of answers is the least it should lean on.)
export const RULES = { minThiItems: 5 };

const opt = (id, label) => ({ id, label });

export const QUESTIONS = {
  age: { id: "age", kind: "number", min: 10, max: 110, text: "How old are you?" },
  duration: { id: "duration", kind: "single", text: "How long have you had tinnitus?",
    options: [opt("lt1m", "Less than a month"), opt("1to3m", "1 to 3 months"), opt("gt3m", "More than 3 months")] },
  side: { id: "side", kind: "single", text: "Where do you hear it?",
    options: [opt("left", "Left ear"), opt("right", "Right ear"), opt("both", "Both ears, or inside my head")] },
  // Replays of the study's patients: their THI total is on record, so it is one question.
  thi_total: { id: "thi_total", kind: "number", min: 0, max: 100, text: "What was the THI score before treatment?" },
};
export const SAFETY_QUESTION = { id: "safety", kind: "multi", text: "First, a quick safety check. Do any of these apply to you right now?",
  options: RED_FLAG_QUESTIONS.map((q) => opt(q.id, q.text)), none: opt("none", "None of these") };
export const STORY_QUESTION = { id: "story", kind: "text",
  text: "In your own words, tell me about your tinnitus: how old you are, which ear, how long you've had it, how much it bothers you. Or skip this and I'll just ask." };

export const SHORT = { age: "Age", duration: "How long", side: "Where", thi_total: "THI score", safety: "Safety check", story: "Own words" };
export const isThi = (id) => /^thi\d+$/.test(id);
export const itemIndex = (id) => Number(id.slice(3)) - 1;

export function question(id, models) {
  if (id === "safety") return SAFETY_QUESTION;
  if (id === "story") return STORY_QUESTION;
  if (isThi(id)) {
    const i = itemIndex(id);
    const item = models.thi.items[i];
    return { id, kind: "single", item: i, n: i + 1, scale: item.scale, text: item.text, options: T.ANSWERS.map((a) => opt(a.id, a.label)) };
  }
  return QUESTIONS[id] ?? null;
}

export function answerText(id, value, models) {
  if (value == null || value === "unsure") return "Not sure";
  if (id === "age" || id === "thi_total") return String(value);
  if (isThi(id)) return T.ANSWERS.find((a) => a.score === value || a.id === value)?.label ?? String(value);
  return QUESTIONS[id]?.options.find((o) => o.id === value)?.label ?? String(value);
}

export function createSession(mode = "patient", extra = {}) {
  return { version: 3, mode, started: new Date().toISOString(), answers: {}, items: T.emptyItems(), thiTotal: null, thiSkipped: false,
    order: [], sources: {}, safety: null, story: null, stop: null, more: false, finished: null, ...extra };
}

const clone = (s) => ({ ...s, answers: { ...s.answers }, items: [...s.items], order: [...s.order], sources: { ...s.sources } });

// Record an answer. Values: a number (age, thi_total), an option id, "unsure", a THI answer id or score,
// an array (safety) or { text } / { skipped } (story).
export function answer(session, id, value, source = "chat") {
  const s = clone(session);
  if (id === "safety") s.safety = value;
  else if (id === "story") s.story = value;
  else if (id === "thi_total") s.thiTotal = value === "unsure" ? null : value;
  else if (isThi(id)) s.items[itemIndex(id)] = typeof value === "number" ? value : T.scoreOf(value);
  else s.answers[id] = value === "unsure" ? null : value;
  if (id === "thi_total" && value === "unsure") s.answers.thi_total = null;
  s.sources[id] = source;
  if (!s.order.includes(id)) s.order.push(id);
  return s;
}

// Fill in answers found in the person's own words (only ones not answered yet).
export function prefill(session, found, source = "story") {
  let s = session;
  for (const [id, value] of Object.entries(found)) {
    if (id === "thi_total" ? s.thiTotal == null : !(id in s.answers)) s = answer(s, id, value, source);
  }
  return s;
}

export function skipThi(session) {
  return { ...clone(session), thiSkipped: true };
}

export function undo(session) {
  const s = clone(session);
  const last = s.order.at(-1);
  if (!last) return s;
  // Answers taken from the person's description go together, with the description itself.
  const remove = s.sources[last] === "story" ? s.order.filter((k) => k === "story" || s.sources[k] === "story") : [last];
  for (const k of remove) {
    if (k === "safety") s.safety = null;
    else if (k === "story") s.story = null;
    else if (k === "thi_total") {
      s.thiTotal = null;
      delete s.answers.thi_total;
    } else if (isThi(k)) s.items[itemIndex(k)] = null;
    else delete s.answers[k];
    delete s.sources[k];
  }
  s.order = s.order.filter((k) => !remove.includes(k));
  if (s.stop && s.order.length < s.stop.at) s.stop = null;
  s.thiSkipped = false;
  s.finished = null;
  return s;
}

export const hasEmergency = (session) =>
  (session.safety ?? []).some((id) => RED_FLAG_QUESTIONS.find((q) => q.id === id)?.level === "emergency");

const usable = (v) => v != null && v !== "unsure";

// The THI total if it is known exactly: given directly, or all 25 items answered.
export function thiKnown(session) {
  if (session.thiTotal != null) return session.thiTotal;
  return session.items.every((v) => v != null) ? T.partialSum(session.items) : null;
}

// Possible values of each input: one node when known, otherwise what the study's patients looked like.
export function nodesFor(session, models, over = {}) {
  const { response, thi } = models;
  const a = { ...session.answers, ...over.answers };
  const items = over.items ?? session.items;
  const thiTotal = over.thiTotal !== undefined ? over.thiTotal : session.thiTotal;
  const one = (v) => [{ v, w: 1 }];
  let thiNodes;
  if (thiTotal != null) thiNodes = one(thiTotal);
  else if (items.every((v) => v != null)) thiNodes = one(T.partialSum(items));
  else if (session.mode === "replay") thiNodes = R.populationNodes(response, "thi");
  else thiNodes = T.totalNodes(thi, items);
  return {
    age: usable(a.age) ? one(a.age) : R.populationNodes(response, "age"),
    thi: thiNodes,
    side: usable(a.side) ? one(a.side) : R.populationNodes(response, "side"),
    duration: usable(a.duration) ? one(a.duration) : R.populationNodes(response, "duration"),
  };
}

export const ensembleFor = (session, models) => R.ensembleOf(models.response, session.mode === "replay" ? session.fold : null);

export function predict(session, models, over = {}, options = {}) {
  return R.predictFor(models.response, ensembleFor(session, models), nodesFor(session, models, over), options);
}

// Questions still worth asking.
export function candidates(session, models) {
  const out = ["age", "duration", "side"].filter((id) => !(id in session.answers));
  if (session.mode === "replay") {
    if (session.thiTotal == null && !("thi_total" in session.answers)) out.push("thi_total");
  } else if (session.thiTotal == null && !session.thiSkipped) {
    const next = T.nextItem(models.thi, session.items);
    if (next != null) out.push(`thi${next + 1}`);
  }
  return out;
}

// Each possible answer to a question, with its chance (from the study's patients, or the THI model for THI items).
export function possibleAnswers(session, models, id) {
  const { response, thi } = models;
  if (id === "age") return R.populationNodes(response, "age").map((n) => ({ over: { answers: { age: n.v } }, w: n.w }));
  if (id === "side" || id === "duration") return R.populationNodes(response, id).map((n) => ({ over: { answers: { [id]: n.v } }, w: n.w }));
  if (id === "thi_total") return R.populationNodes(response, "thi").map((n) => ({ over: { thiTotal: n.v }, w: n.w }));
  const i = itemIndex(id);
  const chances = T.itemChances(thi, session.items, i);
  return [0, 2, 4].map((score) => {
    const items = [...session.items];
    items[i] = score;
    return { over: { items }, w: chances[score] };
  });
}

// How likely the verdict is to be settled after asking `id`, averaged over its possible answers; and how far the
// estimate could move (the lowest and highest average prediction among its answers).
export function value(session, models, id) {
  let settled = 0;
  let total = 0;
  let low = 1;
  let high = 0;
  for (const { over, w } of possibleAnswers(session, models, id)) {
    if (w <= 0) continue;
    const p = predict(session, models, over);
    settled += w * p.settled;
    total += w;
    low = Math.min(low, p.mean);
    high = Math.max(high, p.mean);
  }
  return { id, settled: settled / total, low, high };
}

// May the interview stop now? The verdict must be 95% settled, and the THI must rest on enough answers (or not matter).
export function canStop(session, models, now) {
  if (now.settled < STOP_AT) return false;
  if (session.mode === "replay" || thiKnown(session) != null || session.thiSkipped) return true;
  if (T.answered(session.items).length >= RULES.minThiItems) return true;
  const blind = predict(session, models, { items: T.emptyItems() }, { votesOnly: true });
  return blind.settled >= STOP_AT && blind.leading === now.leading;
}

// What to do next. Pure: the caller records answers and the stop.
export function plan(session, models) {
  if (session.mode !== "replay") {
    if (!session.safety) return { phase: "safety", question: SAFETY_QUESTION };
    if (hasEmergency(session)) return { phase: "emergency" };
    if (!session.story) return { phase: "story", question: STORY_QUESTION };
  }
  const now = predict(session, models);
  const left = candidates(session, models);
  if (session.stop && !session.more) return { phase: "done", prediction: now };
  if (!left.length) return session.stop ? { phase: "done", prediction: now } : { phase: "stop", reason: "complete", prediction: now, remaining: [] };
  if (!session.more && now.settled >= STOP_AT) {
    if (canStop(session, models, now)) return { phase: "stop", reason: "settled", prediction: now, remaining: left };
    // Settled, but the THI rests on too few answers: the next questionnaire item is the only useful question.
    const next = left.find(isThi);
    if (next) return { phase: "question", question: question(next, models), prediction: now, why: { ...value(session, models, next), minimum: true }, values: [] };
  }
  // Age comes first when it isn't known: it is quick, not personal, and moves the estimate a lot.
  if (left.includes("age")) return { phase: "question", question: question("age", models), prediction: now, why: value(session, models, "age"), values: [] };
  const values = left.map((id) => value(session, models, id));
  // Highest chance of settling the verdict; ties go to the earlier, quicker question.
  const best = values.reduce((a, b) => (b.settled > a.settled + 1e-9 ? b : a));
  return { phase: "question", question: question(best.id, models), prediction: now, why: best, values };
}

export function stopInterview(session, step) {
  return { ...clone(session), stop: { at: session.order.length, reason: step.reason, settled: step.prediction.settled, remaining: step.remaining } };
}

// Everything the answers add up to, for the live panel and the clinician summary.
export function summarize(session, models) {
  const prediction = predict(session, models);
  const thiTotal = thiKnown(session);
  const thiEstimate = thiTotal != null ? { known: thiTotal, answered: session.thiTotal != null ? null : 25, mean: thiTotal, lo: thiTotal, hi: thiTotal, exact: true }
    : { ...T.estimate(models.thi, session.items), exact: false };
  const asked = session.order.filter((id) => id !== "safety" && id !== "story");
  const itemsAnswered = T.answered(session.items).length;
  const possible = session.mode === "replay" ? 4 : 3 + 25;
  return {
    prediction, thiTotal, thiEstimate, itemsAnswered, asked: asked.length, possible,
    inputs: { age: session.answers.age, side: session.answers.side, duration: session.answers.duration },
    outOfRange: R.outOfRange(models.response, session.answers.age),
  };
}
