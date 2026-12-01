// Understanding typed answers, on the device: keyword rules.
// It only fills in an answer when the words clearly say so, and the interview shows everything it understood so the
// person can correct it. Anything about self-harm is caught first, whatever is being asked.
//
// A description fills in age, ear, how long, and a THI total if one is stated, never single THI questions: people
// mention the symptoms they have and not the ones they don't, so guessing questionnaire answers from a story would
// push the score up (and the THI is only valid when its questions are answered as written).

const UNSURE = /\b(not sure|unsure|don'?t know|dunno|no idea|can'?t remember|not certain|hard to say)\b/;

const CRISIS = /\b(kill(ing)? myself|suicid\w*|end (it all|my life)|take my (own )?life|don'?t want to (live|be here|go on)|better off dead|hurt(ing)? myself|self[- ]?harm|no reason to live|can'?t go on|want to die)\b/;
const NEURO = /\b(face (is )?(droop|drooping|weak|numb)\w*|slurr\w* (speech|words)|can'?t speak|stroke|worst headache|sudden (severe )?headache|double vision|lost (my )?(vision|sight))\b/;
const SUDDEN_LOSS = /\b(suddenly|overnight|woke up|all of a sudden|out of nowhere)\b[^.]{0,40}\b(deaf|can'?t hear|couldn'?t hear|lost (my |the )?hearing|hearing (went|dropped|disappeared|got worse|is gone))|\b(lost (my |the )?hearing|went deaf)\b[^.]{0,30}\b(suddenly|overnight|in a day|this week)\b/;

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, few: 3, several: 4, couple: 2, "a few": 3, "a couple of": 2 };
const toNumber = (s) => (/^\d+(\.\d+)?$/.test(s) ? Number(s) : NUMBERS[s] ?? null);
const UNIT_MONTHS = { day: 1 / 30, week: 0.25, month: 1, year: 12, decade: 120 };

// "52-year-old" and "I'm 52 years" are ages, not durations.
const isAge = (text, m) => /^\s*-?\s*old\b/.test(text.slice(m.index + m[0].length)) || /\b(i'?m|i am|aged?)\s*$/.test(text.slice(Math.max(0, m.index - 8), m.index));

export function durationMonths(text) {
  const re = /\b(\d+(?:\.\d+)?|a couple of|a few|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|few|several|couple)\s+(?:or so\s+)?(day|week|month|year|decade)s?\b/g;
  for (const m of text.matchAll(re)) {
    const n = toNumber(m[1]);
    if (n != null && !isAge(text, m)) return n * UNIT_MONTHS[m[2]];
  }
  const since = /\bsince (19[4-9]\d|20[0-2]\d)\b/.exec(text);
  if (since) return (new Date().getFullYear() - Number(since[1])) * 12;
  if (/\b(since (i was )?(a )?(kid|child|teen|teenager|childhood|school)|for decades|my whole life|as long as i can remember|forever|for ages)\b/.test(text)) return 180;
  if (/\b(just started|started (this|last) week|a few days|past few days|since yesterday|this week)\b/.test(text)) return 0.2;
  return null;
}

export function durationOption(months) {
  if (months == null) return null;
  if (months < 1) return "lt1m";
  if (months <= 3) return "1to3m";
  return "gt3m";
}

// Hedged answers to a THI question ("only occasionally", "a bit") count as "sometimes".
const SOMETIMES = /\b(sometimes|some times|occasionally|now and then|now and again|at times|a bit|a little|slightly|some days|on and off|kind of|sort of|rarely|from time to time|partly)\b/;

// Rules for answers that can be read from free text.
const RULES = {
  age: (t) => {
    const m = /\b(?:i'?m|i am|aged?|age is|age)\s*(\d{2,3})\b(?!\s*(?:%|points?|on the|thi))/.exec(t) ?? /\b(\d{2,3})\s*(?:years?|yrs?|y\/o|yo)\s*old\b/.exec(t)
      ?? /\b(\d{2,3})\s*-?\s*(?:year|yr)\s*-?\s*old\b/.exec(t);
    if (m && Number(m[1]) >= 10 && Number(m[1]) <= 110) return Number(m[1]);
    const decade = /\bin my (teens|twenties|thirties|forties|fifties|sixties|seventies|eighties)\b/.exec(t);
    return decade ? { teens: 16, twenties: 25, thirties: 35, forties: 45, fifties: 55, sixties: 65, seventies: 75, eighties: 85 }[decade[1]] : null;
  },
  side: (t) => {
    if (/\b(in(side)?|middle of|centre of|center of|whole) (my )?head\b/.test(t)) return "both";
    if (/\b(both ears|both sides|each ear|in both|two ears)\b|^\s*both\s*$/.test(t)) return "both";
    const left = /\bleft (ear|side)\b|\bon the left\b|\bthe left one\b|^\s*left\s*$/.test(t);
    const right = /\bright (ear|side)\b|\bon the right\b|\bthe right one\b|^\s*right\s*$/.test(t);
    if (left && !right) return "left";
    if (right && !left) return "right";
    return null;
  },
  duration: (t) => {
    const clauses = t.split(/[.;!?]/).filter((s) => /\b(for|since|about|over|past|last|almost|nearly|had it|started|began|ago)\b|forever|decades|ages/.test(s));
    const pick = clauses.find((s) => durationMonths(s) != null);
    return pick ? durationOption(durationMonths(pick)) : null;
  },
  thi_total: (t) => {
    const m = /\b(?:thi\b|tinnitus handicap(?: inventory)?)(?: score)?\s*(?:is|was|of|=|:|score|at|around|about)?\s*(?:is|was|of|about|around)?\s*(\d{1,3})\b/.exec(t)
      ?? /\b(\d{1,3})\s*(?:on the|points on the|on my)\s*thi\b/.exec(t);
    return m && Number(m[1]) <= 100 ? Number(m[1]) : null;
  },
};

const YES = /\b(yes|yeah|yep|yup|ya|definitely|certainly|it does|i do|i am|correct|true|absolutely|a lot|always|very much|totally|often|usually|mostly)\b/;
const NO = /\b(no|nope|nah|not really|never|not at all|i don'?t|it doesn'?t|i'?m not|not much)\b/;

// The answer to a specific question typed in words ("about 5 years", "yeah", "the left one", "not sure").
function answerFor(question, t) {
  if (UNSURE.test(t)) return "unsure";
  if (/^thi\d+$/.test(question.id)) {
    if (SOMETIMES.test(t)) return "sometimes";
    if (NO.test(t) && !YES.test(t)) return "no";
    if (YES.test(t) && !NO.test(t)) return "yes";
    return null;
  }
  if (question.id === "duration") {
    if (/\b(less than|under) (a|one) month\b/.test(t)) return "lt1m";
    if (/\b(more than|over) (3|three) months\b|\byears?\b|\blong time\b|\bages\b|\bdecades?\b/.test(t)) return "gt3m";
    const months = durationMonths(t);
    if (months != null) return durationOption(months);
  }
  const rule = RULES[question.id];
  const fromRule = rule ? rule(t) : null;
  if (fromRule != null) return fromRule;
  if (question.kind === "multi" && /\b(none|neither|nothing|no)\b/.test(t)) return [question.none?.id ?? "none"];
  // Fall back to the option whose label shares the most words with the reply.
  const words = new Set(t.split(/[^a-z0-9+]+/).filter((w) => w.length > 2 && !STOP.has(w)));
  let best = null;
  for (const o of question.options ?? []) {
    const label = o.label.toLowerCase().split(/[^a-z0-9+]+/).filter((w) => w.length > 2 && !STOP.has(w));
    const score = label.filter((w) => words.has(w)).length / Math.max(1, label.length);
    if (score > 0 && (!best || score > best.score)) best = { id: o.id, score };
  }
  if (best && best.score >= 0.34) return question.kind === "multi" ? [best.id] : best.id;
  return null;
}

const STOP = new Set(["the", "and", "but", "for", "with", "that", "this", "than", "you", "your", "like", "about", "only", "just", "has", "have", "its", "it's", "are", "was", "were", "been", "ear", "ears", "my"]);

// Read a message. `expecting` is the question currently on screen, if any.
// Returns { crisis, flags: [red-flag ids], answers: { id: value }, expected: value | null }.
export function understand(text, { expecting = null } = {}) {
  const t = ` ${String(text ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ")} `;
  const flags = [];
  if (NEURO.test(t)) flags.push("neuro");
  if (SUDDEN_LOSS.test(t)) flags.push("sudden_hearing_loss");
  const answers = {};
  for (const [id, rule] of Object.entries(RULES)) {
    const value = rule(t);
    if (value != null) answers[id] = value;
  }
  return { crisis: CRISIS.test(t), flags, answers, expected: expecting ? answerFor(expecting, t.trim()) : null };
}
