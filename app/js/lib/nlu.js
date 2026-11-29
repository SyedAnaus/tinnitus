// Understanding typed answers, on the device: keyword rules with simple negation handling.
// It only fills in an answer when the words clearly say so, and the interview shows the person everything it
// understood so they can correct it. Anything about self-harm is caught first, whatever is being asked.

const NEGATION = /\b(no|not|never|none|without|nor|neither|hardly|don'?t|doesn'?t|didn'?t|isn'?t|wasn'?t|haven'?t|hasn'?t|can'?t|cannot|aren'?t)\b/;
const UNSURE = /\b(not sure|unsure|don'?t know|dunno|no idea|can'?t remember|maybe|not certain|hard to say)\b/;
const YES = /\b(yes|yeah|yep|yup|ya|sure|definitely|certainly|i do|it does|i have|correct|true|absolutely|indeed|often|always)\b/;
const NO = /\b(no|nope|nah|not really|never|i don'?t|it doesn'?t|i haven'?t|none|not at all)\b/;

const CRISIS = /\b(kill(ing)? myself|suicid\w*|end (it all|my life)|take my (own )?life|don'?t want to (live|be here|go on)|better off dead|hurt(ing)? myself|self[- ]?harm|no reason to live|can'?t go on|want to die)\b/;
const NEURO = /\b(face (is )?(droop|drooping|weak|numb)\w*|slurr\w* (speech|words)|can'?t speak|stroke|worst headache|sudden (severe )?headache|double vision|lost (my )?(vision|sight))\b/;
const SUDDEN_LOSS = /\b(suddenly|overnight|woke up|all of a sudden|out of nowhere)\b[^.]{0,40}\b(deaf|can'?t hear|couldn'?t hear|lost (my |the )?hearing|hearing (went|dropped|disappeared|got worse|is gone))|\b(lost (my |the )?hearing|went deaf)\b[^.]{0,30}\b(suddenly|overnight|in a day|this week)\b/;

// True if a negation word comes within a few words before the match.
function negated(text, index) {
  const before = text.slice(Math.max(0, index - 32), index);
  const words = before.split(/\s+/).slice(-4).join(" ");
  return NEGATION.test(words);
}

function find(text, re) {
  const m = re.exec(text);
  return m ? { phrase: m[0], negated: negated(text, m.index) } : null;
}

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, few: 3, several: 4, couple: 2, "a few": 3, "a couple of": 2 };
const toNumber = (s) => (/^\d+(\.\d+)?$/.test(s) ? Number(s) : NUMBERS[s] ?? null);
const UNIT_MONTHS = { day: 1 / 30, week: 0.25, month: 1, year: 12, decade: 120 };

// "52-year-old" and "I'm 52 years" are ages, not durations.
const isAge = (text, m) => /^\s*-?\s*old\b/.test(text.slice(m.index + m[0].length)) || /\b(i'?m|i am|aged?)\s*$/.test(text.slice(Math.max(0, m.index - 8), m.index));

function durationMonths(text) {
  const re = /\b(\d+(?:\.\d+)?|a couple of|a few|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|few|several|couple)\s+(?:or so\s+)?(day|week|month|year|decade)s?\b/g;
  for (const m of text.matchAll(re)) {
    const n = toNumber(m[1]);
    if (n != null && !isAge(text, m)) return n * UNIT_MONTHS[m[2]];
  }
  const since = /\bsince (19[4-9]\d|20[0-2]\d)\b/.exec(text);
  if (since) return (new Date().getFullYear() - Number(since[1])) * 12;
  if (/\b(since (i was )?(a )?(kid|child|teen|teenager|childhood|school)|for decades|my whole life|as long as i can remember|forever)\b/.test(text)) return 180;
  if (/\b(recently|just started|started (this|last) (week|month)|a few days|past few weeks|new)\b/.test(text)) return 1;
  return null;
}

function durationOption(months) {
  if (months == null) return null;
  if (months < 3) return "lt3m";
  if (months < 12) return "3to12m";
  if (months < 60) return "1to4y";
  if (months < 120) return "5to9y";
  return "10y";
}

function yearsOption(text) {
  const re = /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|few|several|couple)\s+years?\b/g;
  for (const m of text.matchAll(re)) {
    const n = toNumber(m[1]);
    if (n != null && !isAge(text, m)) return n < 1 ? "lt1y" : n < 5 ? "1to4y" : n < 15 ? "5to14y" : "15y";
  }
  return null;
}

// Rules for answers that can be read from free text. Each returns an option id (or array for multi) or null.
const RULES = {
  age: (t) => {
    const m = /\b(?:i'?m|i am|aged?|age is|age)\s*(\d{2,3})\b/.exec(t) ?? /\b(\d{2,3})\s*(?:years?|yrs?|y\/o|yo)\s*old\b/.exec(t)
      ?? /\b(\d{2,3})\s*-?\s*(?:year|yr)\s*-?\s*old\b/.exec(t) ?? /\b(\d{2})\s*(?:m|f)\b/.exec(t);
    if (m && Number(m[1]) >= 16 && Number(m[1]) <= 110) return Number(m[1]);
    const decade = /\bin my (twenties|thirties|forties|fifties|sixties|seventies|eighties)\b/.exec(t);
    return decade ? { twenties: 25, thirties: 35, forties: 45, fifties: 55, sixties: 65, seventies: 75, eighties: 85 }[decade[1]] : null;
  },
  sex: (t) => {
    if (/\b(i'?m|i am|as) an? (woman|female|girl|lady|mother|mum|mom)\b|\b\d{2}\s*-?\s*(year|yr)s?\s*-?\s*old (woman|female)\b|\b\d{2}\s*f\b/.test(t)) return "female";
    if (/\b(i'?m|i am|as) an? (man|male|guy|father|dad)\b|\b\d{2}\s*-?\s*(year|yr)s?\s*-?\s*old (man|male)\b|\b\d{2}\s*m\b/.test(t)) return "male";
    return null;
  },
  tinnitus_duration: (t) => {
    // Prefer a sentence that isn't about work ("I worked in a factory for 20 years").
    const sentences = clauses(t).filter((s) => /\b(for|since|about|over|past|last|almost|nearly|had it|started|began|ago)\b|forever|decades/.test(s));
    const pick = sentences.find((s) => !JOB.test(s) && durationMonths(s) != null) ?? sentences.find((s) => durationMonths(s) != null);
    return pick ? durationOption(durationMonths(pick)) : null;
  },
  tinnitus_frequency: (t) => {
    if (/\b(all the time|constant(ly)?|almost always|always (there|on)|never (stops|goes away)|non-?stop|24\/7|every waking|permanent(ly)?|day and night)\b/.test(t)) return "always";
    if (/\b(every day|daily|each day|most days)\b/.test(t)) return "daily";
    if (/\b(every week|weekly|(a )?few times a week|once a week|couple (of )?times a week)\b/.test(t)) return "weekly";
    if (/\b(once a month|monthly|every month|few times a month)\b/.test(t)) return "monthly";
    if (/\b(rarely|once in a (blue moon|while)|hardly ever)\b/.test(t)) return "rarely";
    return null;
  },
  tinnitus_loud_only: (t) => (/\bonly (after|when|following)\b[^.]{0,30}\b(loud|concert|gig|club|music|shooting|noise)/.test(t) ? "yes" : null),
  tinnitus_sleep: (t) => {
    if (/\b(sleep (fine|well|ok|okay)|no (trouble|problem) sleeping|doesn'?t (bother|affect) (my )?sleep)\b/.test(t)) return "no";
    if (/\b(can'?t|cannot|trouble|hard to|struggle to|difficult\w* to|unable to|never) (get to |fall )?(sleep|asleep)|keeps me (up|awake)|wakes me( up)?\b/.test(t)) return "yes";
    const hit = find(t, /\b(sleep\w*|fall asleep|at night|bedtime|in bed|night ?time)\b/);
    return hit && !hit.negated ? "yes" : null;
  },
  tinnitus_problem: (t) => {
    if (/\b(drives me (crazy|mad|nuts|insane)|unbearable|can'?t (cope|stand it|take it)|ruin\w*|tortur\w*|miserable|desperate|huge problem|big problem|really bad|severe|debilitating|hell)\b/.test(t)) return "big";
    if (/\b(doesn'?t (really )?bother me|not a problem|no problem|don'?t (really )?mind|used to it|not bothered)\b/.test(t)) return "no_problem";
    if (/\b(a little|slightly|mildly|minor|small problem|not too bad|bit annoying|a bit)\b[^.]{0,15}\b(annoy\w*|bother\w*|problem)/.test(t)) return "small";
    if (/\b(annoying|bothers me|bothersome|frustrat\w*|distracting|moderate problem)\b/.test(t)) return "moderate";
    return null;
  },
  hearing_self: (t) => {
    if (/\b(deaf|very hard of hearing|severe hearing loss|can'?t hear (anything|much))\b/.test(t) && !/\bdeaf in one\b/.test(t)) return "lot";
    if (/\b(hearing aids?)\b/.test(t) && !negated(t, t.indexOf("hearing aid"))) return "moderate";
    if (/\b(a (little|bit) (of )?(trouble|hard of hearing|deaf)|slight(ly)? (hearing loss|deaf)|mild hearing loss)\b/.test(t)) return "little";
    if (/\b(hearing is (fine|good|great|ok|okay|normal)|hear (fine|well|perfectly)|good hearing|normal hearing)\b/.test(t)) return "good";
    if (/\b(excellent|perfect) hearing\b/.test(t)) return "excellent";
    return null;
  },
  noise_difficulty: (t) => {
    const hit = find(t, /\b(hard|difficult|struggle|can'?t follow|trouble|hard time)\b[^.]{0,40}\b(restaurant|noisy|background noise|crowd\w*|part(y|ies)|bars?|pubs?|groups?)\b|\b(restaurants?|noisy places?|background noise|crowds?)\b[^.]{0,30}\b(hard|difficult|struggle|can'?t)/);
    return hit && !hit.negated ? "usually" : null;
  },
  ear_infections: (t) => {
    const hit = find(t, /\b(lots of|many|several|frequent|recurring|recurrent|a lot of|always (had|got|getting)|loads of) ear infections\b|\b(grommets|ear tubes)\b/);
    if (hit) return hit.negated ? "no" : "yes";
    return /\b(never (had|got) (an? )?ear infections?)\b/.test(t) ? "no" : null;
  },
  firearm_rounds: (t) => {
    if (/\bnever (fired|shot|used) (a |any )?(gun|firearm|rifle)s?\b/.test(t)) return "none";
    if (/\b(thousands of rounds|(\d,?\d{3}|thousands) (of )?(rounds|shots))\b/.test(t)) return "1000plus";
    return null;
  },
  work_noise_years: (t) => {
    if (/\bnever worked (anywhere|somewhere) (loud|noisy)\b/.test(t)) return "none";
    // Only the sentence that mentions the job counts, so "ringing for 3 years" isn't read as 3 years of loud work.
    const sentence = clauses(t).find((s) => { const job = find(s, JOB); return job && !job.negated; });
    return sentence ? yearsOption(sentence) : null;
  },
  work_very_loud: (t) => (/\b(had to shout|shout(ing)? to be heard|so loud (that )?(we|i|you) (had to )?shout)\b/.test(t) ? "yes" : null),
  leisure_noise: (t) => (/\b(every (week|weekend)|weekly|most weekends|all the time|regularly|several times a week)\b[^.]{0,40}\b(concerts?|gigs?|clubs?|loud music|band|drums|motorbike|motorcycle|power tools|festivals?)\b|\b(concerts?|gigs?|clubs?|loud music|band|drums|motorbike|motorcycle|power tools)\b[^.]{0,40}\b(every (week|weekend)|weekly|most weekends|regularly|several times a week)\b/.test(t) ? "yes" : null),

  sound: (t) => {
    const order = [
      ["pulse", /\b(puls\w*|heart ?beat|whoosh\w*|thump\w*|throb\w*|beating)\b/],
      ["click", /\b(click\w*|tick\w*|flutter\w*|crackl\w*|tapping|typewriter|morse)\b/],
      ["music", /\b(music|song|tune|singing|voices|melody|choir)\b/],
      ["roar", /\b(roar\w*|rumbl\w*|ocean|waves|seashell|low[- ]pitch\w*|engine)\b/],
      ["hiss", /\b(hiss\w*|static|shh+|steam|white noise|sizzl\w*|air (leak|escaping))\b/],
      ["buzz", /\b(buzz\w*|hum|humming|drone|droning|electrical hum|bees|cicadas?|crickets?)\b/],
      ["tone", /\b(ring\w*|whistl\w*|tone|beep\w*|high[- ]pitch\w*|squeal\w*|kettle|eee+)\b/],
    ];
    const hit = order.find(([, re]) => { const f = find(t, re); return f && !f.negated; });
    return hit ? hit[0] : null;
  },
  heartbeat: (t) => {
    const hit = find(t, /\b(in time with|matches|same (time|rhythm) as|with) (my )?(heart ?beat|pulse|heart)\b/);
    return hit ? (hit.negated ? "no" : "yes") : null;
  },
  side: (t) => {
    if (/\b(in(side)?|middle of|centre of|center of|whole) (my )?head\b/.test(t)) return "head";
    if (/\b(both ears|both sides|each ear|in both)\b/.test(t)) return "both";
    const left = /\bleft (ear|side)\b|\bon the left\b|\bthe left one\b/.test(t);
    const right = /\bright (ear|side)\b|\bon the right\b|\bthe right one\b/.test(t);
    if (left && !right) return "left";
    if (right && !left) return "right";
    return null;
  },
  side_hearing: (t) => (/\b(worse|bad|poor|deaf|reduced|lower) (hearing )?(in|on) (that|the same|my (left|right)) (ear|side)\b|\bdeaf in (my )?(left|right|one) ear\b/.test(t) ? "yes" : null),
  onset: (t) => {
    const found = [];
    const trigger = /\b(after|since|following|from|began|started|when)\b/;
    const near = (re) => { const m = re.exec(t); return m && trigger.test(t.slice(Math.max(0, m.index - 40), m.index + 40)) && !negated(t, m.index); };
    if (near(/\b(concert|gig|festival|club|explosion|blast|gunshot|bomb|firework\w*|shooting|loud (noise|bang|music)|ied)\b/)) found.push("noise");
    if (near(/\b(cold|flu|covid|sinus\w*|ear infection|virus|infection)\b/)) found.push("illness");
    if (/\b(whiplash|concussion|head injury|hit my head|car (accident|crash)|neck injury)\b/.test(t)) found.push("injury");
    if (near(/\b(medication|medicine|antibiotics?|chemo\w*|aspirin|ibuprofen|diuretic|furosemide|lasix|quinine|hydroxychloroquine|gentamicin|cisplatin|new (pills?|drugs?|meds?))\b/)) found.push("medicine");
    if (near(/\b(stress\w*|burn ?out|grief|bereavement|divorce|exams?|lost my job)\b/)) found.push("stress");
    if (!found.length && /\b(gradual\w*|slowly|crept up|came on slowly)\b/.test(t)) found.push("none");
    return found.length ? found : null;
  },
  somatic_modulation: (t) => {
    const hit = find(t, /\b(jaw|clench\w*|teeth|neck|head|chew\w*|mouth)\b[^.]{0,40}\b(louder|chang\w*|worse|quieter|different|pitch|goes up|softer)\b|\b(louder|chang\w*|worse|quieter|different)\b[^.]{0,30}\bwhen i (move|turn|clench|open|press|chew|tilt)\b/);
    return hit ? (hit.negated ? "no" : "yes") : null;
  },
  body: (t) => {
    const found = [];
    const pos = (re) => { const f = find(t, re); return f && !f.negated; };
    if (pos(/\b(neck (pain|ache|problems|stiffness)|stiff neck|shoulder (pain|tension)|headaches?|migraines?)\b/)) found.push("neck_pain");
    if (pos(/\b(tmj|tmd|jaw (pain|click\w*|joint|problems?|aches?|locks))\b/)) found.push("tmd");
    if (pos(/\b(grind\w* (my )?teeth|teeth grinding|bruxism|night ?guard|mouth ?guard|clench\w* (my )?(teeth|jaw) (at night|in my sleep|a lot|all the time))\b/)) found.push("bruxism");
    if (pos(/\b(dental (problems?|work)|tooth ?ache|root canal|wisdom teeth|abscess)\b/)) found.push("dental");
    return found.length ? found : null;
  },
  posture: (t) => (/\b(posture|hunched|slouch\w*|at (my|the) (computer|desk)|sleeping position|lying (down|on my))\b[^.]{0,40}\b(louder|worse)\b|\b(louder|worse)\b[^.]{0,40}\b(posture|hunched|at (my|the) (computer|desk)|lying (down|on my))\b/.test(t) ? "yes" : null),
  varies: (t) => (/\b(fluctuat\w*|varies|changes (in )?(pitch|volume|loudness)|goes up and down|gets louder and (quieter|softer)|moves (around|between))\b/.test(t) ? "yes" : null),
  ear_symptoms: (t) => {
    const found = [];
    const pos = (re) => { const f = find(t, re); return f && !f.negated; };
    if (pos(/\b(dizz(y|iness)|vertigo|spinning|room spins|off balance|unsteady)\b/)) found.push("vertigo");
    if (pos(/\b(full(ness)?|blocked|plugged|clogged|under ?water|muffled|cotton wool|pressure in (my )?ears?)\b/)) found.push("fullness");
    if (pos(/\b(pop(ping|s)?|crackl\w*|when i (swallow|yawn))\b/)) found.push("popping");
    return found.length ? found : null;
  },
  sound_sensitivity: (t) => {
    const hit = find(t, /\b((sensitive|sensitivity) to (sound|noise)s?|sounds? (hurt|are painful|is painful|too loud)|hyperacusis|can'?t (stand|bear|tolerate) (loud )?(noise|sounds?)|loud (sounds|noises) (hurt|are painful))\b/);
    return hit ? (hit.negated ? "no" : "often") : null;
  },
  impact: (t) => {
    const found = [];
    const pos = (re) => { const f = find(t, re); return f && !f.negated; };
    if (/\b(can'?t|cannot|hard to|trouble|struggle to|unable to) (concentrate|focus|think)\b/.test(t) || pos(/\b(concentrat\w*|focus\w*|distract\w*)\b/)) found.push("concentration");
    if (pos(/\b(anxi(ous|ety)|depress\w*|low mood|irritab\w*|panic\w*|upset|crying|mood)\b/)) found.push("mood");
    if (pos(/\b(can'?t work|stopped (working|going out)|off work|miss(ing|ed)? (work|school)|can'?t do (anything|my job)|daily life|day to day)\b/)) found.push("daily");
    return found.length ? found : null;
  },
};

// Options for answers typed to a specific question ("about 5 years", "yeah", "the left one", "not sure").
function answerFor(question, t) {
  if (UNSURE.test(t)) return "unsure";
  const rule = RULES[question.id];
  const fromRule = rule ? rule(t) : null;
  if (fromRule != null) return fromRule;
  const ids = (question.options ?? []).map((o) => o.id);
  if (question.kind !== "multi" && ids.length === 2 && ids.includes("yes") && ids.includes("no")) {
    if (NO.test(t) && !YES.test(t)) return "no";
    if (YES.test(t) && !NO.test(t)) return "yes";
  }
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

const clauses = (t) => t.split(/[.;!?,]|and|but/);
const JOB = /\b(construction|factory|factories|mill|mines?|mining|machinist|mechanic|carpenter|welder|steel|airport|aircraft|navy|military|army|drummer|warehouse|tractor|chainsaw|sawmill|shipyard|railroad|foundry|manufacturing|industrial|jackhammer|demolition)\b/;

const STOP = new Set(["the", "and", "but", "for", "with", "that", "this", "than", "you", "your", "like", "about", "only", "just", "has", "have", "its", "it's", "are", "was", "were", "been"]);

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
  return { crisis: CRISIS.test(t), flags, answers, expected: expecting ? answerFor(expecting, t) : null };
}
