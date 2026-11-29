import { contributionBars, probabilityMeter } from "../charts.js";
import { RED_FLAG_QUESTIONS, evaluateRedFlags } from "../lib/redflags.js";
import { isAsked, predict } from "../lib/triage.js";
import { triageModel } from "../models.js";
import * as store from "../store.js";
import { banner, choiceGroup, fill, h, pct } from "../ui.js";

export const QUESTION_LABELS = {
  age: "Age", sex: "Sex", hearing_self: "How you rate your hearing", quiet_room: "Hearing across a quiet room",
  noise_difficulty: "Trouble in background noise", frustration: "Frustration with hearing", ear_infections: "Ear infections",
  tinnitus: "Having tinnitus", tinnitus_duration: "How long you've had tinnitus", tinnitus_frequency: "How often you notice it",
  tinnitus_loud_only: "Only after loud sounds", tinnitus_problem: "How much of a problem it is", firearm_rounds: "Firearm use",
  work_noise_years: "Years of loud work", work_very_loud: "Very loud work", leisure_noise: "Loud noise outside work",
};
const YES_NO = [{ id: "no", label: "No" }, { id: "yes", label: "Yes" }];

export async function render(root) {
  const model = await triageModel();
  const saved = store.get("check");
  const state = { flags: { ...(saved?.flags ?? {}) }, answers: { ...(saved?.answers ?? {}) }, age: saved?.age ?? "" };
  const body = h("div", { class: "stack" });
  root.append(
    h("h1", {}, "Check"),
    h("p", { class: "lead" }, `Questions about warning signs, your hearing and noise. An AI model trained on ${model.n.toLocaleString()} people whose hearing was actually measured estimates whether you may have hearing loss, and tells you how sure it is.`),
    body);
  if (saved?.results) showResults();
  else showForm();

  function showForm(focusId) {
    const flagBanners = h("div", { class: "stack" });
    const updateFlags = () => fill(flagBanners, ...evaluateRedFlags(state.flags).map((f) => banner(f.level, f.title, f.advice)));
    updateFlags();
    const flagCard = h("section", { class: "card" },
      h("h2", {}, "1. Warning signs"),
      h("p", { class: "muted" }, "Some symptoms need a doctor, not an app. These follow the NICE tinnitus guideline."),
      RED_FLAG_QUESTIONS.map((q) => choiceGroup({ legend: q.text, options: YES_NO, value: state.flags[q.id], onChange: (v) => { state.flags[q.id] = v; updateFlags(); } })),
      h("div", { style: { marginTop: "16px" } }, flagBanners));

    const ageInput = h("input", { type: "number", min: 18, max: 110, value: state.age, style: { width: "120px" }, oninput: () => (state.age = ageInput.value) });
    const sex = model.questions.find((q) => q.id === "sex");
    const aboutCard = h("section", { class: "card" },
      h("h2", {}, "2. About you"),
      h("label", { class: "field" }, "Age", h("span", { class: "hint" }, "The model learned from adults aged 20 to 80."), ageInput),
      h("div", { style: { marginTop: "18px" } },
        choiceGroup({ legend: sex.text, options: sex.options, value: state.answers.sex, onChange: (v) => (state.answers.sex = v) }),
        h("p", { class: "small muted", style: { marginTop: "6px" } }, "Asked because hearing loss rates differ between males and females in the data.")));

    const list = h("div");
    const parents = new Set(model.questions.map((q) => q.if).filter(Boolean));
    const renderQuestions = () => fill(list, ...model.questions.filter((q) => q.id !== "sex" && isAsked(model, state.answers, q.id)).map((q) =>
      choiceGroup({
        legend: q.text,
        options: q.options.filter((o) => !(q.if && o.id === "none")),
        value: state.answers[q.id],
        unsure: !parents.has(q.id),
        onChange: (v) => {
          state.answers[q.id] = v;
          if (parents.has(q.id)) renderQuestions();
        },
      })));
    renderQuestions();
    const questionsCard = h("section", { class: "card" }, h("h2", {}, "3. Your hearing and noise exposure"), list);

    const error = h("div");
    const submit = h("div", { class: "row" },
      h("button", { class: "btn btn-primary btn-big", onclick: () => {
        const problems = validate();
        if (problems.length) {
          fill(error, banner("soon", "A few answers are missing", problems.join(" · ")));
          error.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        finish();
      } }, "See my results"));
    fill(body, flagCard, aboutCard, questionsCard, error, submit);
    if (focusId) document.getElementById(focusId)?.scrollIntoView();
  }

  function validate() {
    const problems = [];
    if (RED_FLAG_QUESTIONS.some((q) => !state.flags[q.id])) problems.push("Answer every warning-sign question");
    const age = Number(state.age);
    if (!state.age || !(age >= 18 && age <= 110)) problems.push("Enter your age (18 or older)");
    if (!state.answers.sex) problems.push("Choose your sex");
    const missing = model.questions.filter((q) => q.id !== "sex" && isAsked(model, state.answers, q.id) && !state.answers[q.id]);
    if (missing.length) problems.push(`${missing.length} hearing question${missing.length > 1 ? "s" : ""} unanswered`);
    return problems;
  }

  function finish() {
    const age = Number(state.age);
    const results = Object.fromEntries(Object.keys(model.targets).map((t) => {
      const r = predict(model, t, state.answers, age);
      return [t, { probability: r.probability, level: r.level.label, contributions: r.contributions.slice(0, 6) }];
    }));
    store.set("check", { ...state, age, results, redFlags: evaluateRedFlags(state.flags), date: new Date().toISOString() });
    showResults();
    window.scrollTo(0, 0);
  }

  function showResults() {
    const check = store.get("check");
    const flags = check.redFlags ?? [];
    const cards = Object.entries(model.targets).map(([id, target]) => resultCard(model, id, target, check));
    fill(body, 
      flags.length ? h("div", { class: "stack" }, h("h2", {}, "First: warning signs"), flags.map((f) => banner(f.level, f.title, f.advice)),
        h("p", { class: "muted small" }, "These matter more than anything below.")) : banner("good", "No warning signs reported", "None of your answers needs urgent medical attention."),
      h("div", { class: "grid-2" }, cards),
      nextSteps(model, check),
      modelCard(model),
      h("div", { class: "row no-print" },
        h("button", { class: "btn", onclick: () => showForm() }, "Change my answers"),
        h("a", { class: "btn btn-primary", href: "#/measure" }, "Next: Measure")));
  }
}

function resultCard(model, id, target, check) {
  const r = check.results[id];
  const level = target.levels.find((l) => l.label === r.level);
  return h("section", { class: "card" },
    h("h2", {}, target.title),
    h("div", { class: "row", style: { alignItems: "baseline", gap: "14px" } },
      h("span", { class: "big-number" }, pct(r.probability)),
      h("span", { class: "level-name" }, r.level)),
    h("div", { style: { margin: "14px 0 10px" } }, probabilityMeter(r.probability, target.levels)),
    h("p", { class: "small" }, `When the model says "${level.label}", ${pct(level.observed)} of people in the data really had it (${level.n.toLocaleString()} people, tested on data the model didn't learn from).`),
    h("p", { class: "small muted" }, target.definition),
    h("h3", { style: { marginTop: "16px" } }, "What moved the estimate"),
    contributionBars(r.contributions.slice(0, 5), (q) => QUESTION_LABELS[q] ?? q),
    h("p", { class: "small muted", style: { marginTop: "8px" } }, "Red raised it, blue lowered it, compared with the average person in the data."));
}

function nextSteps(model, check) {
  const items = [];
  const hl = check.results.hearing_loss;
  const hf = check.results.hf_hearing_loss;
  if (hl.probability >= 0.15 || hf.probability >= 0.4) {
    items.push(["Get your hearing tested", "An audiologist can measure it properly. The Measure page has a screening test you can try now. If you do have hearing loss, hearing aids are one of the best-proven ways to ease tinnitus (UNITI trial, 2025)."]);
  }
  if (hf.probability >= 0.4) items.push(["Protect your ears", "High-frequency hearing loss often comes from noise. Use ear plugs or muffs around loud sound so it doesn't get worse."]);
  if (["moderate", "big"].includes(check.answers.tinnitus_problem)) {
    items.push(["Tinnitus is bothering you: CBT has the best evidence", "Cognitive behavioural therapy reduces how much tinnitus bothers people. See Retrain for what an app-based programme looks like, and ask a clinician about it."]);
  }
  if (check.answers.tinnitus === "yes") items.push(["Measure your tinnitus", "Matching its pitch unlocks sounds tuned to you on the Relief page."]);
  return h("section", { class: "card" }, h("h2", {}, "Suggested next steps"),
    h("ol", { class: "stack", style: { paddingLeft: "20px", margin: 0 } }, items.map(([t, d]) => h("li", {}, h("strong", {}, t), h("div", { class: "muted" }, d)))));
}

function modelCard(model) {
  const t = model.targets.hearing_loss;
  return h("details", {},
    h("summary", {}, "How the AI makes this estimate"),
    h("div", { class: "stack small", style: { marginTop: "10px" } },
      h("p", {}, `It is a logistic regression model trained on ${model.n.toLocaleString()} adults from the US National Health and Nutrition Examination Survey (2011-2020), whose hearing was measured with professional audiometry. It turns your answers into a probability.`),
      h("p", {}, `Tested on people it never saw (5-fold cross-validation), it scored an AUC of ${t.auc.toFixed(2)} (95% CI ${t.auc_ci[0].toFixed(2)}-${t.auc_ci[1].toFixed(2)}) for hearing loss, and ${t.auc_tinnitus.toFixed(2)} among people with tinnitus. AUC is 1.0 for perfect and 0.5 for guessing. Its probabilities are well calibrated: when it says 30%, about 30% really have it.`),
      h("p", {}, "It is a screening estimate, not a diagnosis. Only a hearing test can tell you about your hearing.")));
}
