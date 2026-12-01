// Tinnitus pitch matching by repeated two-choice comparisons ("which sound is closer to your tinnitus?").
// Each answer halves the range of possible pitches (on a log scale), so 7 answers narrow
// 250 Hz - 12 kHz down to about half a semitone. Repeating the whole match shows how consistent it is.

export function createPitchMatch({ minHz = 250, maxHz = 12000, steps = 7 } = {}) {
  return { lo: Math.log2(minHz), hi: Math.log2(maxHz), steps, answers: [] };
}

// The two sounds to compare now: a quarter and three quarters of the way across the current range.
export function currentPair(match) {
  const w = match.hi - match.lo;
  return { a: 2 ** (match.lo + w / 4), b: 2 ** (match.lo + (3 * w) / 4) };
}

// choice: "a" (the lower sound was closer) or "b" (the higher sound was closer).
export function answer(match, choice) {
  const mid = (match.lo + match.hi) / 2;
  return {
    ...match,
    lo: choice === "b" ? mid : match.lo,
    hi: choice === "a" ? mid : match.hi,
    answers: [...match.answers, choice],
  };
}

export function isDone(match) {
  return match.answers.length >= match.steps;
}

export function estimate(match) {
  return 2 ** ((match.lo + match.hi) / 2);
}

// One octave down, the match itself and one octave up, to catch "octave confusion":
// people often match a sound exactly one octave away from their tinnitus.
export function octaveOptions(hz, minHz = 250, maxHz = 12000) {
  return [hz / 2, hz, hz * 2].filter((f) => f >= minHz && f <= maxHz);
}

const semitones = (a, b) => 12 * Math.abs(Math.log2(a / b));

// How well repeated matches agree. A spread near 12 semitones means one run picked the wrong octave.
export function consistency(matchesHz) {
  const logs = matchesHz.map(Math.log2);
  const centre = 2 ** (logs.reduce((s, v) => s + v, 0) / logs.length);
  const spread = matchesHz.length < 2 ? 0 : semitones(Math.max(...matchesHz), Math.min(...matchesHz));
  let rating = "consistent";
  if (spread > 9 && spread < 15) rating = "octave confusion";
  else if (spread > 3) rating = "inconsistent";
  return { hz: centre, spreadSemitones: spread, rating };
}
