// Warning signs that need a doctor rather than an app, from the NICE tinnitus guideline (NG155, 2020).
// These are fixed rules on purpose: safety decisions should not depend on a statistical model.

export const LEVELS = {
  emergency: { rank: 0, title: "Get help now" },
  urgent: { rank: 1, title: "Be seen within 24 hours" },
  two_weeks: { rank: 2, title: "Be seen within 2 weeks" },
  refer: { rank: 3, title: "Ask for a specialist referral" },
  consider: { rank: 4, title: "Mention this to your doctor" },
  soon: { rank: 4, title: "Book a doctor's appointment" },
};

// The safety check at the start of every interview (one multiple-choice question).
export const RED_FLAG_QUESTIONS = [
  {
    id: "self_harm",
    text: "Thoughts of harming yourself, or that life isn't worth living",
    level: "emergency",
    ref: "NICE 1.2.1",
    advice: "Please talk to someone now. In the US, call or text 988 (Suicide & Crisis Lifeline). Elsewhere, call your local emergency number. Tinnitus can be very distressing, and help is available.",
  },
  {
    id: "neuro",
    text: "New face weakness, trouble speaking, vision changes, numbness, or a sudden severe headache",
    level: "emergency",
    ref: "NICE 1.2.2",
    advice: "Call emergency services or go to an emergency department now. These can be signs of a stroke or another serious problem.",
  },
  {
    id: "acute_vertigo",
    text: "Severe spinning dizziness right now that isn't settling",
    level: "emergency",
    ref: "NICE 1.2.2",
    advice: "Get medical help now (emergency department or urgent care). Uncontrolled vertigo needs to be seen straight away.",
  },
  {
    id: "sudden_hearing_loss",
    text: "Hearing that suddenly got worse (over 3 days or less) in the past 30 days",
    level: "urgent",
    ref: "NICE 1.2.3",
    advice: "Get seen within 24 hours (urgent care, an ear specialist or an emergency department). Sudden hearing loss can sometimes be treated, but only if it is treated quickly.",
  },
  {
    id: "hearing_worsening",
    text: "Hearing that got suddenly worse more than 30 days ago, or is getting worse over weeks",
    level: "two_weeks",
    ref: "NICE 1.2.5",
    advice: "Ask to be seen within 2 weeks by a hearing specialist or your doctor.",
  },
  {
    id: "ear_pain",
    text: "Ear pain, or fluid coming out of an ear",
    level: "soon",
    ref: "",
    advice: "See a doctor. This can be an infection that needs treatment.",
  },
];

// answers: { [id]: "yes" | "no" }. Returns the flags that apply, most serious first.
export function evaluateRedFlags(answers) {
  return RED_FLAG_QUESTIONS.filter((q) => answers[q.id] === "yes")
    .map((q) => ({ id: q.id, level: q.level, title: LEVELS[q.level].title, advice: q.advice, ref: q.ref }))
    .sort((a, b) => LEVELS[a.level].rank - LEVELS[b.level].rank);
}

export const sortFlags = (flags) => [...flags].sort((a, b) => LEVELS[a.level].rank - LEVELS[b.level].rank);
