// The adaptive interview: what to ask next, and what the answers add up to (pure logic; pages/interview.js talks).
//
// Order: safety check -> the person's own description -> age and sex -> survey questions chosen one at a time by
// expected information gain about the tinnitus type, stopping when sure -> clinical questions (fixed rules) -> done.
// Answers a person already gave in their own words are never asked again.

import { CLINICAL_QUESTIONS, evaluateClinical, nextClinical } from "./clinical.js";
import { RED_FLAG_QUESTIONS, evaluateRedFlags, sortFlags } from "./redflags.js";
import * as T from "./types.js";

const opt = (id, label) => ({ id, label });
const OFTEN = [opt("never", "Never"), opt("seldom", "Seldom"), opt("half", "About half the time"), opt("usually", "Usually"), opt("always", "Always")];

// The survey questions in conversational words. Option ids match the NHANES coding the model was trained on, and the
// meaning of each question is kept (only the phrasing is friendlier).
export const SURVEY_QUESTIONS = {
  sex: { text: "What sex were you assigned at birth? It matters because hearing loss and noise exposure differ a lot between men and women in the survey.",
    options: [opt("female", "Female"), opt("male", "Male")] },
  hearing_self: { text: "Without a hearing aid, how would you describe your hearing?",
    options: [opt("excellent", "Excellent"), opt("good", "Good"), opt("little", "A little trouble"), opt("moderate", "Moderate trouble"), opt("lot", "A lot of trouble, or deaf")] },
  quiet_room: { text: "In a quiet room, without seeing their face, could you understand someone across the room who...",
    options: [opt("whisper", "...whispers"), opt("normal_voice", "...talks normally (but not a whisper)"), opt("shout_or_more", "...only if they shout, or not even then")] },
  noise_difficulty: { text: "When there's background noise, like in a busy restaurant, how often is it hard to follow a conversation?", options: OFTEN },
  frustration: { text: "How often does your hearing make you feel frustrated when you talk with family or friends?", options: OFTEN },
  ear_infections: { text: "Have you ever had 3 or more ear infections, including as a child?", options: [opt("no", "No"), opt("yes", "Yes")] },
  tinnitus_duration: { text: "How long have you had the tinnitus?",
    options: [opt("lt3m", "Less than 3 months"), opt("3to12m", "3 to 12 months"), opt("1to4y", "1 to 4 years"), opt("5to9y", "5 to 9 years"), opt("10y", "10 years or more")] },
  tinnitus_frequency: { text: "Over the past year, how often have you noticed it?",
    options: [opt("rarely", "Less than once a month"), opt("monthly", "At least once a month"), opt("weekly", "At least once a week"), opt("daily", "At least once a day"), opt("always", "Almost always")] },
  tinnitus_loud_only: { text: "Do you only notice it after loud sounds or loud music?", options: [opt("no", "No"), opt("yes", "Yes, only then")] },
  tinnitus_sleep: { text: "Does it bother you when you're going to sleep?", options: [opt("no", "No"), opt("yes", "Yes")] },
  tinnitus_problem: { text: "Overall, how much of a problem is it for you?",
    options: [opt("no_problem", "No problem"), opt("small", "A small problem"), opt("moderate", "A moderate problem"), opt("big", "A big or very big problem")] },
  firearm_rounds: { text: "Have you ever used firearms, for hunting, target shooting, work or the military? Roughly how many rounds in total?",
    options: [opt("none", "Never used them"), opt("lt100", "Fewer than 100"), opt("100to999", "100 to 999"), opt("1000plus", "1,000 or more")] },
  work_noise_years: { text: "Have you worked somewhere so loud you had to raise your voice to be heard, for 4 or more hours a day? For how long?",
    options: [opt("none", "Never"), opt("lt1y", "Less than a year"), opt("1to4y", "1 to 4 years"), opt("5to14y", "5 to 14 years"), opt("15y", "15 years or more")] },
  work_very_loud: { text: "Was any of that work so loud you had to shout to be understood?", options: [opt("no", "No"), opt("yes", "Yes")] },
  leisure_noise: { text: "Outside work, have you ever spent 10 or more hours a week around very loud noise or music, so loud you'd have to shout to be heard?",
    options: [opt("no", "No"), opt("yes", "Yes")] },
};

export const AGE_QUESTION = { id: "age", kind: "number", text: "Let's start with the basics. How old are you?", min: 18, max: 110 };
export const STORY_QUESTION = { id: "story", kind: "text",
  text: "In your own words, what is your tinnitus like? For example: what it sounds like, which ear, how long you've had it, and what makes it worse. Or skip this, and I'll just ask." };
export const SAFETY_QUESTION = { id: "safety", kind: "multi", text: "First, a safety check. Do any of these apply to you right now?",
  options: RED_FLAG_QUESTIONS.map((q) => opt(q.id, q.text)), none: opt("none", "None of these") };

export const surveyQuestion = (id) => ({ id, kind: "single", ...SURVEY_QUESTIONS[id] });

// Short names for showing answers back (chat chips, the clinician summary).
export const SHORT_LABELS = {
  age: "Age", sex: "Sex", hearing_self: "Own hearing", quiet_room: "Across a quiet room", noise_difficulty: "Hard in background noise",
  frustration: "Frustrated by hearing", ear_infections: "3+ ear infections", tinnitus_duration: "Had it for", tinnitus_frequency: "How often",
  tinnitus_loud_only: "Only after loud sounds", tinnitus_sleep: "Bothers sleep", tinnitus_problem: "How big a problem", firearm_rounds: "Firearms",
  work_noise_years: "Loud work", work_very_loud: "Shouting-loud work", leisure_noise: "Loud leisure noise", sound: "Sounds like",
  heartbeat: "With the heartbeat", others_hear: "Others can hear it", side: "Where", side_hearing: "Worse hearing on that side",
  onset: "Around the start", medicine_name: "Medicine", somatic_modulation: "Changes with jaw or neck", body: "Also has",
  somatic_together: "Comes with neck or jaw pain", posture: "Louder in some postures", varies: "Pitch or loudness varies",
  ear_symptoms: "Ear symptoms", vertigo_duration: "Dizzy spells last", vertigo_count: "Dizzy spells", fluctuating: "Ear symptoms fluctuate",
  sound_sensitivity: "Sound sensitivity", impact: "Makes harder", safety: "Safety check",
};

// The words for an answer: "Not sure", an option label, several labels, or the age.
export function answerText(id, value) {
  if (value == null) return "";
  if (value === "unsure") return "Not sure";
  if (id === "age") return String(value);
  const q = question(id);
  const options = [...(q?.options ?? []), ...(q?.none ? [q.none] : [])];
  const label = (v) => options.find((o) => o.id === v)?.label ?? v;
  return Array.isArray(value) ? value.map(label).join("; ") : label(value);
}

export function question(id) {
  if (id === "age") return AGE_QUESTION;
  if (id === "story") return STORY_QUESTION;
  if (id === "safety") return SAFETY_QUESTION;
  if (SURVEY_QUESTIONS[id]) return surveyQuestion(id);
  const c = CLINICAL_QUESTIONS.find((q) => q.id === id);
  return c ?? null;
}

export function createSession(mode = "patient") {
  return { version: 2, mode, started: new Date().toISOString(), age: null, answers: {}, sources: {}, order: [],
    safety: null, story: null, stop: null, more: false };
}

const clone = (s) => ({ ...s, answers: { ...s.answers }, sources: { ...s.sources }, order: [...s.order] });

// Record an answer. `value` is an option id, an array (multiple choice), "unsure", a number (age) or text (story).
export function answer(session, id, value, source = "chat") {
  const s = clone(session);
  if (id === "age") s.age = value;
  else if (id === "safety") s.safety = value;
  else if (id === "story") s.story = value;
  else s.answers[id] = value;
  s.sources[id] = source;
  if (!s.order.includes(id)) s.order.push(id);
  return s;
}

// Fill in answers found in the person's own words (only questions not answered yet).
export function prefill(session, found) {
  let s = session;
  for (const [id, value] of Object.entries(found)) {
    if (id === "age" ? s.age == null : !(id in s.answers) && question(id)) s = answer(s, id, value, "story");
  }
  return s;
}

export function undo(session) {
  const s = clone(session);
  const last = s.order.at(-1);
  if (!last) return s;
  // Answers taken from the person's description go together, with the description itself.
  const remove = s.sources[last] === "story" ? s.order.filter((k) => k === "story" || s.sources[k] === "story") : [last];
  for (const k of remove) {
    if (k === "age") s.age = null;
    else if (k === "safety") s.safety = null;
    else if (k === "story") s.story = null;
    else delete s.answers[k];
    delete s.sources[k];
  }
  s.order = s.order.filter((k) => !remove.includes(k));
  if (s.stop && s.order.length < s.stop.at) s.stop = null;
  return s;
}

export const hasEmergency = (session) =>
  (session.safety ?? []).some((id) => RED_FLAG_QUESTIONS.find((q) => q.id === id)?.level === "emergency");

export function currentPosterior(session, types, measured = {}) {
  return T.posterior(types, T.observations(types, { age: session.age, answers: session.answers, measured }));
}

// What to do next. Pure: the caller records answers and the adaptive stop.
export function plan(session, { types }) {
  const replay = session.mode === "replay";
  if (!replay) {
    if (!session.safety) return { phase: "safety", question: SAFETY_QUESTION };
    if (hasEmergency(session)) return { phase: "emergency" };
    if (!session.story) return { phase: "story", question: STORY_QUESTION };
  }
  if (session.age == null) return { phase: "intake", question: AGE_QUESTION };
  if (!("sex" in session.answers)) return { phase: "intake", question: surveyQuestion("sex") };
  if (!session.stop || session.more) {
    const p = currentPosterior(session, types);
    const { best, gains } = T.bestQuestion(types, p, session.answers);
    const reason = session.more ? (best ? null : "exhausted") : T.stopReason(types, p, best);
    if (!reason) {
      return { phase: "adaptive", question: surveyQuestion(best.id), gain: best.gain, gains, p, why: T.explainQuestion(types, p, best.id) };
    }
    if (!session.stop) return { phase: "adaptive-stop", reason, p, remaining: T.candidates(types, session.answers) };
  }
  if (!replay) {
    const q = nextClinical(session.answers);
    if (q) return { phase: "clinical", question: q };
  }
  return { phase: "done" };
}

export function stopAdaptive(session, { reason, p, remaining }) {
  return { ...clone(session), stop: { at: session.order.length, reason, confidence: Math.max(...p), skipped: remaining } };
}

// Thresholds from a saved hearing test, in the shape types.measuredIndicators expects.
export function hearingEars(hearing) {
  if (!hearing?.ears) return null;
  const toList = (r) => r.summary.map((x) => x.mean);
  if (hearing.ears.left && hearing.ears.right) return { L: toList(hearing.ears.left), R: toList(hearing.ears.right) };
  const one = hearing.ears.both ?? hearing.ears.left ?? hearing.ears.right;
  return one ? { both: toList(one) } : null;
}

// Everything the answers add up to, for the live panel and the clinician summary.
export function summarize(session, { types, triage, hearing = null }) {
  const { answers, age } = session;
  const p = currentPosterior(session, types);
  const ears = hearingEars(hearing);
  const measured = ears ? T.measuredIndicators(ears) : null;
  const pMeasured = measured ? currentPosterior(session, types, measured) : null;
  const final = pMeasured ?? p;
  const ranked = final.map((v, k) => ({ k, p: v, type: types.types[k] })).sort((a, b) => b.p - a.p);
  const hasAge = age != null;
  const loss = hasAge ? T.lossProbability(types, triage, "hearing_loss", { age, answers }) : null;
  const hf = hasAge ? T.lossProbability(types, triage, "hf_hearing_loss", { age, answers }) : null;
  const communication = ["little", "moderate", "lot"].includes(answers.hearing_self) || ["half", "usually", "always"].includes(answers.noise_difficulty)
    || ["half", "usually", "always"].includes(answers.frustration);
  const clinical = evaluateClinical(answers, { lossProbability: loss, communication });
  const safetyFlags = evaluateRedFlags(Object.fromEntries((session.safety ?? []).map((id) => [id, "yes"])));
  const surveyIds = ["age", "sex", ...T.questionIds(types)];
  const status = surveyIds.map((id) => {
    if (id === "age") return { id, state: hasAge ? "answered" : "pending" };
    const ind = T.indicator(types, id);
    if (!T.applies(types, answers, ind)) return { id, state: "n/a" };
    if (id in answers) return { id, state: answers[id] === "unsure" ? "unsure" : "answered", source: session.sources[id] };
    return { id, state: session.stop && !session.more ? "skipped" : "pending" };
  });
  return {
    p, pMeasured, measured, ranked, top: ranked[0], certainty: Math.max(...final),
    loss, hf, lossLevel: loss != null ? T.lossLevel(triage, "hearing_loss", loss) : null,
    audiogram: T.predictedAudiogram(types, final),
    clinical, flags: sortFlags([...safetyFlags, ...clinical.flags]),
    status, asked: status.filter((s) => s.state === "answered" || s.state === "unsure").length,
    total: status.filter((s) => s.state !== "n/a").length,
  };
}
