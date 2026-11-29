// Hearing-loss risk from questionnaire answers.
// Uses the logistic regression trained on NHANES by analysis/train_triage.py (app/models/triage.json).

function question(model, id) {
  return model.questions.find((q) => q.id === id);
}

// Whether a follow-up question applies: its parent's answer must not be "no" or "none".
export function isAsked(model, answers, questionId) {
  const q = question(model, questionId);
  if (!q.if) return true;
  const parent = resolvedAnswer(model, answers, q.if);
  return parent !== "no" && parent !== "none";
}

// The answer the model uses: the user's answer, the most common answer if they were unsure,
// or the first option ("none"/"no") for a follow-up that doesn't apply.
export function resolvedAnswer(model, answers, questionId) {
  const q = question(model, questionId);
  if (q.if && !isAsked(model, answers, questionId)) return q.options[0].id;
  const value = answers[questionId];
  return value && value !== "unsure" ? value : q.default;
}

export function encode(model, answers, age) {
  const [lo, hi] = model.age_range;
  const a = Math.min(Math.max(Number(age), lo), hi);
  return model.features.map((f) => {
    if (f.kind === "age") return a / 10;
    if (f.kind === "hinge") return Math.max(0, a - f.knot) / 10;
    return resolvedAnswer(model, answers, f.question) === f.option ? 1 : 0;
  });
}

// Probability, confidence level, and how much each answer pushed the estimate up or down
// (in log-odds, compared with the average person in the training data).
export function predict(model, targetId, answers, age) {
  const target = model.targets[targetId];
  const x = encode(model, answers, age);
  const z = x.reduce((sum, v, j) => sum + target.coefficients[j] * v, target.intercept);
  const probability = 1 / (1 + Math.exp(-z));
  const level = target.levels.find((l) => probability >= l.min && probability < l.max) ?? target.levels.at(-1);

  const byQuestion = new Map();
  model.features.forEach((f, j) => {
    const key = f.kind === "option" ? f.question : "age";
    const effect = target.coefficients[j] * (x[j] - model.feature_means[j]);
    byQuestion.set(key, (byQuestion.get(key) ?? 0) + effect);
  });
  const contributions = [...byQuestion]
    .map(([questionId, value]) => ({ questionId, value }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return { probability, level, contributions };
}
