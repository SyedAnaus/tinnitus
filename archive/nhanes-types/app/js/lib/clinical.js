// What the tinnitus is like, asked after the adaptive questions. Survey data can't answer these, so they follow
// published clinical rules instead of a trained model:
//   - NICE guideline NG155 (2020), Tinnitus: assessment and management (recommendation numbers as "NICE 1.x.y")
//   - Michiels et al. 2018, Trends in Hearing: consensus features of somatosensory tinnitus
//   - Lopez-Escamez et al. 2015, Journal of Vestibular Research: Barany Society criteria for Meniere's disease
// Every question can be answered "Not sure", which counts as no information.

import { LEVELS, sortFlags } from "./redflags.js";

const YES_NO = [{ id: "no", label: "No" }, { id: "yes", label: "Yes" }];
const has = (answers, id, value) => Array.isArray(answers[id]) && answers[id].includes(value);
const yes = (answers, id) => answers[id] === "yes";

export const CLINICAL_QUESTIONS = [
  {
    id: "sound", kind: "single", text: "What does your tinnitus sound like, mostly?",
    options: [
      { id: "tone", label: "Ringing, whistling or a tone" }, { id: "hiss", label: "Hissing or static" },
      { id: "buzz", label: "Buzzing or humming" }, { id: "roar", label: "Low roaring" },
      { id: "pulse", label: "Pulsing or whooshing" }, { id: "click", label: "Clicking or ticking" },
      { id: "music", label: "Music or voices" },
    ],
  },
  { id: "heartbeat", kind: "single", when: (a) => a.sound === "pulse", options: YES_NO,
    text: "Does it pulse in time with your heartbeat? You can check by feeling your pulse at your wrist." },
  { id: "others_hear", kind: "single", when: (a) => ["pulse", "click"].includes(a.sound), options: YES_NO,
    text: "Has anyone else, such as a doctor, ever been able to hear the sound from your ear?" },
  {
    id: "side", kind: "single", text: "Where do you hear it?",
    options: [{ id: "both", label: "Both ears" }, { id: "left", label: "Mostly the left ear" },
      { id: "right", label: "Mostly the right ear" }, { id: "head", label: "Inside my head" }],
  },
  { id: "side_hearing", kind: "single", when: (a) => ["left", "right"].includes(a.side), options: YES_NO,
    text: "Is your hearing also worse on that side?" },
  {
    id: "onset", kind: "multi", text: "Did any of these happen around the time it started? Choose all that apply.",
    options: [
      { id: "noise", label: "A very loud noise (concert, gunshot, explosion)" }, { id: "illness", label: "A cold, flu or ear infection" },
      { id: "injury", label: "A head or neck injury, like whiplash" }, { id: "medicine", label: "Starting a new medicine" },
      { id: "stress", label: "A very stressful time" },
    ],
    none: { id: "none", label: "None of these / it came on gradually" },
  },
  { id: "medicine_name", kind: "single", when: (a) => has(a, "onset", "medicine"), options: [
    { id: "aspirin", label: "High-dose aspirin or anti-inflammatories" }, { id: "antibiotic", label: "An antibiotic" },
    { id: "chemo", label: "Chemotherapy" }, { id: "diuretic", label: "A water tablet (diuretic)" },
    { id: "quinine", label: "Quinine or an antimalarial" }, { id: "other", label: "Something else" }],
    text: "Which kind of medicine was it?" },
  { id: "somatic_modulation", kind: "single", options: YES_NO, try: true,
    text: "Let's try something. Clench your teeth hard, push your jaw forward, then turn your head as far as is comfortable each way. Does the tinnitus change while you do it?" },
  {
    id: "body", kind: "multi", text: "Do you often have any of these?",
    options: [{ id: "neck_pain", label: "Neck, shoulder or head pain" }, { id: "tmd", label: "Jaw joint problems (clicking, pain)" },
      { id: "bruxism", label: "Clenching or grinding my teeth" }, { id: "dental", label: "Dental problems" }],
    none: { id: "none", label: "None of these" },
  },
  { id: "somatic_together", kind: "single", options: YES_NO, when: somaticScreen,
    text: "Did the tinnitus start, or does it get worse, at the same time as neck or jaw pain?" },
  { id: "posture", kind: "single", options: YES_NO, when: somaticScreen,
    text: "Does it get louder in certain postures, like hunched over a computer or lying a certain way?" },
  { id: "varies", kind: "single", options: YES_NO, when: somaticScreen,
    text: "Do its pitch, loudness or position change from moment to moment or day to day?" },
  {
    id: "ear_symptoms", kind: "multi", text: "Any of these ear symptoms?",
    options: [{ id: "vertigo", label: "Spells of spinning dizziness (vertigo)" }, { id: "fullness", label: "Ear feels full, blocked or under pressure" },
      { id: "popping", label: "Popping or crackling, or it changes when I swallow or yawn" }],
    none: { id: "none", label: "None of these" },
  },
  { id: "vertigo_duration", kind: "single", when: (a) => has(a, "ear_symptoms", "vertigo"), text: "How long do the dizzy spells usually last?",
    options: [{ id: "seconds", label: "Under a minute" }, { id: "minutes", label: "A few minutes (under 20)" },
      { id: "20m_12h", label: "20 minutes to 12 hours" }, { id: "12_24h", label: "12 to 24 hours" }, { id: "days", label: "More than a day" }] },
  { id: "vertigo_count", kind: "single", when: (a) => has(a, "ear_symptoms", "vertigo"), text: "How many spells have you had?",
    options: [{ id: "one", label: "Just one" }, { id: "two_plus", label: "Two or more" }] },
  { id: "fluctuating", kind: "single", options: YES_NO, when: (a) => has(a, "ear_symptoms", "vertigo"),
    text: "Do your hearing, tinnitus or ear fullness come and go, or get worse around the spells?" },
  {
    id: "sound_sensitivity", kind: "single", text: "Do everyday sounds, like dishes clattering or traffic, feel uncomfortably loud or even painful?",
    options: [{ id: "no", label: "No" }, { id: "sometimes", label: "Sometimes" }, { id: "often", label: "Often" }],
  },
  {
    id: "impact", kind: "multi", text: "Does your tinnitus make any of these harder? Choose all that apply.",
    options: [{ id: "concentration", label: "Concentrating" }, { id: "mood", label: "My mood (anxious, low or irritable)" },
      { id: "daily", label: "My usual daily activities, work or school" }],
    none: { id: "none", label: "None of these" },
  },
];

function somaticScreen(a) {
  return yes(a, "somatic_modulation") || (Array.isArray(a.body) && a.body.some((v) => v !== "none"));
}

export const clinicalQuestion = (id) => CLINICAL_QUESTIONS.find((q) => q.id === id);

// The next clinical question that applies and hasn't been answered.
export function nextClinical(answers) {
  return CLINICAL_QUESTIONS.find((q) => !(q.id in answers) && (!q.when || q.when(answers))) ?? null;
}

export const clinicalApplies = (answers, q) => !q.when || q.when(answers);

// ---------- Findings ----------

const DISTRESS_WORDS = { low: "Low", moderate: "Moderate", high: "High" };

export function distressLevel(answers) {
  const impacts = (answers.impact ?? []).filter((v) => v !== "none");
  const problem = answers.tinnitus_problem;
  if (problem === "big" || impacts.includes("daily") || impacts.length >= 2) return "high";
  if (problem === "moderate" || impacts.length === 1 || (answers.tinnitus_sleep === "yes" && problem !== "no_problem")) return "moderate";
  if (problem || answers.impact) return "low";
  return null;
}

// Michiels et al. 2018: features that, if present, strongly suggest a somatosensory influence. None has to be
// present in every patient, and the panel warned that modulation alone can lead to over-diagnosis.
export function somaticFeatures(answers) {
  const f = [];
  if (yes(answers, "somatic_modulation")) f.push("Changes with jaw or neck movement");
  if (yes(answers, "somatic_together")) f.push("Started or worsens together with neck or jaw pain");
  if (has(answers, "onset", "injury")) f.push("Started after a head or neck injury");
  if (yes(answers, "posture")) f.push("Louder in certain postures");
  if (yes(answers, "varies")) f.push("Pitch, loudness or position varies");
  if (has(answers, "body", "neck_pain")) f.push("Frequent neck, shoulder or head pain");
  if (has(answers, "body", "tmd")) f.push("Jaw joint problems");
  if (has(answers, "body", "bruxism")) f.push("Clenching or grinding teeth");
  if (has(answers, "body", "dental")) f.push("Dental problems");
  return f;
}

// Clinical features, warning flags and evidence-based next steps.
// context: { lossProbability, communication } where communication is true if hearing trouble is reported.
export function evaluateClinical(answers, context = {}) {
  const features = [];
  const flags = [];
  const add = (list, item) => list.push(item);

  if (answers.sound === "pulse") {
    const sync = answers.heartbeat === "yes";
    add(features, { id: "pulsatile", title: sync ? "Pulsatile tinnitus, in time with the heartbeat" : "Pulsing tinnitus",
      detail: sync ? "Heartbeat-synchronous tinnitus can come from blood-flow causes, which imaging can find." : "A pulsing sound should be checked by a doctor.",
      ref: "NICE 1.4.9" });
    add(flags, { id: "pulsatile", level: "consider", title: LEVELS.consider.title, ref: "NICE 1.2.7, 1.4.9",
      advice: "Pulsing tinnitus should be checked by a doctor, who may arrange a scan. If it started suddenly, get seen soon." });
  }
  if (answers.sound === "click") {
    add(features, { id: "clicking", title: "Clicking or ticking tinnitus",
      detail: "Rhythmic clicking can come from small muscle spasms in the middle ear or palate, which an ENT doctor can check.", ref: "NICE 1.4.9" });
  }
  if (yes(answers, "others_hear")) {
    add(features, { id: "objective", title: "Others can hear it (objective tinnitus)", detail: "A sound others can hear has a physical source that can be looked for.", ref: "NICE 1.2.6" });
    add(flags, { id: "objective", level: "refer", title: LEVELS.refer.title, ref: "NICE 1.2.6",
      advice: "Tinnitus that other people can hear should be assessed by a specialist." });
  }
  if (answers.sound === "music") {
    add(features, { id: "musical", title: "Music or voices", detail: "Hearing music with no source ('musical tinnitus') is more common with hearing loss. Mention it to your clinician.", ref: "" });
  }
  if (["left", "right"].includes(answers.side)) {
    const asym = yes(answers, "side_hearing");
    add(features, { id: "unilateral", title: asym ? "One-sided tinnitus with worse hearing on that side" : "One-sided tinnitus",
      detail: asym ? "Uneven hearing with one-sided tinnitus should be investigated." : "Tinnitus mainly in one ear should be checked if it persists.",
      ref: asym ? "NICE 1.2.6, 1.4.7" : "NICE 1.2.7, 1.4.7" });
    add(flags, asym
      ? { id: "asymmetric", level: "refer", title: LEVELS.refer.title, ref: "NICE 1.2.6", advice: "Tinnitus with hearing that is worse on one side should be assessed by a specialist." }
      : { id: "one_ear", level: "consider", title: LEVELS.consider.title, ref: "NICE 1.2.7", advice: "If tinnitus stays in one ear, ask whether you need a referral." });
  }

  const somatic = somaticFeatures(answers);
  if (somatic.length) {
    const strong = somatic.length >= 2;
    add(features, { id: "somatic", title: strong ? "Somatosensory features (several)" : "A somatosensory feature",
      detail: `${somatic.join("; ")}. ${strong ? "Together these strongly suggest the jaw or neck play a part" : "One feature alone doesn't confirm a jaw or neck cause"}; a physical examination can check.`,
      items: somatic, ref: "Michiels et al. 2018" });
  }

  const vertigo = has(answers, "ear_symptoms", "vertigo");
  if (vertigo) {
    const meniere = answers.vertigo_count === "two_plus" && ["20m_12h", "12_24h"].includes(answers.vertigo_duration) && yes(answers, "fluctuating");
    add(features, meniere
      ? { id: "meniere", title: "Pattern fits probable Ménière's disease", ref: "Bárány Society 2015",
        detail: "Two or more vertigo spells of 20 minutes to 24 hours, with ear symptoms that come and go. An ENT doctor can confirm it; a low-pitch hearing loss on an audiogram would support it." }
      : { id: "vertigo", title: "Dizzy spells (vertigo)", ref: "NICE 1.4.6",
        detail: "Vertigo together with tinnitus should be checked by a doctor." });
    add(flags, { id: "vertigo", level: meniere ? "refer" : "consider", title: (meniere ? LEVELS.refer : LEVELS.consider).title, ref: "NICE 1.4.6",
      advice: meniere ? "Ask for an ENT referral to look for Ménière's disease." : "Dizziness spells with tinnitus should be checked by a doctor." });
  }
  if (has(answers, "ear_symptoms", "fullness") || has(answers, "ear_symptoms", "popping") || has(answers, "onset", "illness")) {
    const items = [has(answers, "ear_symptoms", "fullness") && "ear feels full or blocked", has(answers, "ear_symptoms", "popping") && "popping or crackling",
      has(answers, "onset", "illness") && "started with a cold, flu or ear infection"].filter(Boolean);
    add(features, { id: "middle_ear", title: "Middle-ear features", items, ref: "NICE 1.4.2",
      detail: `${capitalise(items.join("; "))}. These can point to Eustachian tube or middle-ear problems, or ear wax, which are often treatable.` });
  }
  if (has(answers, "onset", "medicine")) {
    add(features, { id: "medicine", title: "Started with a new medicine", ref: "",
      detail: "Some medicines can cause or worsen tinnitus. Review it with the prescriber, and don't stop any medicine without advice." });
  }
  if (has(answers, "onset", "noise")) {
    add(features, { id: "noise_onset", title: "Started after a very loud noise", ref: "NICE 1.1.4",
      detail: "Acoustic trauma. Protecting the ears from more loud noise matters." });
  }
  if (["sometimes", "often"].includes(answers.sound_sensitivity)) {
    add(features, { id: "sound_sensitivity", title: answers.sound_sensitivity === "often" ? "Strong sound sensitivity" : "Some sound sensitivity", ref: "",
      detail: "Everyday sounds feel too loud (possible hyperacusis). This changes the advice on sound therapy and on wearing ear protection." });
  }
  const distress = distressLevel(answers);
  if (distress) {
    const impacts = (answers.impact ?? []).filter((v) => v !== "none");
    const parts = [answers.tinnitus_problem && `rated a ${PROBLEM_WORDS[answers.tinnitus_problem]}`, answers.tinnitus_sleep === "yes" && "affects sleep",
      ...impacts.map((v) => IMPACT_WORDS[v])].filter(Boolean);
    add(features, { id: "distress", title: `${DISTRESS_WORDS[distress]} impact on daily life`, level: distress, ref: "NICE 1.3.1",
      detail: parts.length ? `${capitalise(parts.join("; "))}.` : "Little reported impact." });
    if (impacts.includes("daily")) {
      add(flags, { id: "distress", level: "two_weeks", title: LEVELS.two_weeks.title, ref: "NICE 1.2.5",
        advice: "If tinnitus still stops your usual activities after you've had tinnitus support, NICE advises being seen within 2 weeks." });
    }
  }

  return { features, flags: sortFlags(flags), steps: nextSteps(answers, features, distress, context) };
}

const PROBLEM_WORDS = { no_problem: "no problem", small: "small problem", moderate: "moderate problem", big: "big problem" };
const IMPACT_WORDS = { concentration: "harder to concentrate", mood: "affects mood", daily: "gets in the way of daily activities" };
const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Next steps for the clinician, each tied to its source. Ordered: assessments, imaging, management.
function nextSteps(answers, features, distress, { lossProbability = null, communication = false } = {}) {
  const ids = new Set(features.map((f) => f.id));
  const steps = [];
  const add = (group, text, ref) => steps.push({ group, text, ref });

  add("assess", "Audiological assessment, including high frequencies.", "NICE 1.4.1");
  if (ids.has("middle_ear")) add("assess", "Otoscopy and tympanometry: middle-ear or Eustachian tube problem suspected.", "NICE 1.4.2");
  if (distress && distress !== "low") add("assess", "Measure the impact with the Tinnitus Functional Index.", "NICE 1.3.1");
  if (answers.tinnitus_sleep === "yes") add("assess", "Ask about sleep; consider the Insomnia Severity Index.", "NICE 1.3.5");
  if (ids.has("somatic")) add("assess", "Examine the jaw and neck; physiotherapy or dental assessment may help.", "Michiels et al. 2018");
  if (ids.has("meniere") || ids.has("vertigo")) add("assess", "ENT assessment of the dizziness, with an audiogram including low frequencies.", "Bárány Society 2015");
  if (ids.has("medicine")) add("assess", "Review recent medicines with the prescriber.", "");

  if (ids.has("pulsatile")) add("imaging", "Imaging for pulsatile tinnitus (MR angiogram or MRI if examination and audiology are normal).", "NICE 1.4.9");
  else if (ids.has("vertigo") || ids.has("meniere")) add("imaging", "MRI of the internal auditory meati (non-pulsatile tinnitus with otological symptoms).", "NICE 1.4.6");
  else if (ids.has("unilateral")) add("imaging", "Consider MRI of the internal auditory meati (one-sided tinnitus).", "NICE 1.4.7");
  else add("imaging", "No imaging needed for tinnitus in both ears without other signs.", "NICE 1.4.8");

  add("manage", "Information and reassurance, including safe listening and hearing protection.", "NICE 1.1.3-1.1.4");
  if (lossProbability != null) {
    if (lossProbability >= 0.4 && communication) add("manage", "If the audiogram confirms hearing loss that affects communication, offer hearing aids.", "NICE 1.5.1");
    else if (lossProbability >= 0.15) add("manage", "If hearing loss is confirmed, consider hearing aids even without communication difficulty.", "NICE 1.5.2");
    else add("manage", "Hearing aids aren't indicated unless the audiogram shows hearing loss.", "NICE 1.5.3");
  }
  if (distress === "high" || distress === "moderate") {
    add("manage", "If distress continues after tinnitus support, offer stepped psychological therapy, starting with digital CBT.", "NICE 1.5.4");
  }
  add("avoid", "Betahistine is not recommended for tinnitus.", "NICE 1.5.5");
  return steps;
}

// Every warning flag from the safety check and the clinical answers, most serious first.
export function allFlags(safetyFlags, clinicalFlags) {
  return sortFlags([...safetyFlags, ...clinicalFlags]);
}
