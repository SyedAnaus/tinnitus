import { columnChart, lineChart, reliabilityChart } from "../charts.js";
import { allModels } from "../models.js";
import * as store from "../store.js";
import { banner, h, icon, label, pct } from "../ui.js";

const STRATEGIES = [
  ["random", "Random order", "var(--muted)"],
  ["standard", "Standard order", "var(--t3)"],
  ["best_fixed", "Best fixed order", "var(--t1)"],
  ["adaptive", "Adaptive (the app)", "var(--signal)"],
];

export async function render(root) {
  const { types, triage } = await allModels();
  const ev = types.evaluation;
  const hl = triage.targets.hearing_loss;
  const part = (tag, title, ...body) => h("section", { class: "tile stack" }, label(tag), h("h2", { style: { marginTop: "4px" } }, title), ...body);
  const fig = (node, caption) => h("figure", { style: { margin: "6px 0 0" } }, node, h("figcaption", { class: "tiny faint", style: { marginTop: "6px" } }, caption));
  const ch = ev.chosen;
  const counts = ev.curves.adaptive.questions;

  root.append(
    label("The science"),
    h("h1", { style: { marginTop: "12px" } }, "How it works"),
    h("p", { class: "lead" }, "Tinnitus is subjective: there's no blood test or scan for it, and it differs from person to person. "
      + "This project asks how machine learning could help an audiologist start an appointment already knowing which kind of tinnitus a patient probably has, how sure that is, and what to check."),
    h("div", { class: "stack section", style: { "--stack": "12px" } },
      part("Part A · real data", "Finding types of tinnitus in survey data",
        h("p", {}, `The US National Health and Nutrition Examination Survey (NHANES 2011-2020) asked thousands of adults about their hearing, noise exposure and tinnitus, then measured their hearing in a sound booth. `
          + `${types.n.toLocaleString()} adults with tinnitus and a complete hearing test were used to train the model (another ${types.holdout_n} were locked away for a final test).`),
        h("p", {}, "A latent class analysis assumes each person belongs to one hidden type, and that within a type, answers and hearing results are independent. "
          + "It fits the types by expectation-maximisation, from 40 random starting points. The Bayesian information criterion chose six types. "
          + "Each type has its own answer patterns and its own average audiogram."),
        h("a", { class: "btn small", href: "#/types" }, "See the six types", icon("arrow"))),
      part("Part B · the interview", "Asking the most useful question next",
        h("p", {}, "Before each question, the app works out how likely each type is from the answers so far (Bayes' rule). For every question it hasn't asked, it calculates the expected information gain: "
          + "how much, on average, the answer would shrink its uncertainty about the type. It asks the best one. It stops when it is "
          + `${pct(types.rule.sure)} sure, or when no question would add ${types.rule.min_gain} bits. This is the same idea that picks the next beep in the hearing test.`),
        h("p", {}, `To test it fairly, 5-fold cross-validation was used: the model was refitted without each fifth of the ${ev.cv_people.toLocaleString()} people, and those people were then interviewed by the computer using their real survey answers. `
          + "The 'right answer' for each person is the type the model gives them when it also sees their measured audiogram, which the interview never sees."),
        h("div", { class: "grid cols-2" },
          fig(lineChart(STRATEGIES.map(([id, name, color]) => ({ label: name, color, width: id === "adaptive" ? 2.6 : 2,
            points: ev.curves[id].questions.map((q, i) => [q, ev.curves[id].agreement[i]]) })), {
            height: 300, x: { label: "Questions asked (including age and sex)", ticks: counts.filter((q) => q % 2 === 0), tip: (q) => `${q} questions` },
            y: { label: "Same type as with the hearing test", min: 0.4, max: 0.8, ticks: [0.4, 0.5, 0.6, 0.7, 0.8], format: (v) => pct(v) },
            ceiling: { value: ev.ceiling, label: `asking everything: ${pct(ev.ceiling)}` },
          }), "Agreement with the hearing-test type after each number of questions. Adaptive reaches 95% of the full-questionnaire accuracy after "
            + `${ev.needed.adaptive.to_95} questions; the standard order needs ${ev.needed.standard.to_95}, the best fixed order ${ev.needed.best_fixed.to_95} and random order ${ev.needed.random.to_95}.`),
          fig(reliabilityChart(ev.reliability), "When the app says it is X% sure, is it right X% of the time? Dots near the dashed line mean its confidence is honest. Bigger dots = more people; lines = 95% ranges.")),
        h("div", { class: "grid cols-3" },
          result(`${ch.questions.toFixed(1)}`, "questions on average", `out of up to ${counts.at(-1)}, with the stopping rule`),
          result(pct(ch.agreement), "same type as with the hearing test", `vs. ${pct(ev.ceiling)} when every question is asked`),
          result(ch.hl_auc.toFixed(2), "AUC for measured hearing loss", "after the short interview (1.0 perfect, 0.5 guessing)")),
        h("div", { class: "grid cols-2", style: { alignItems: "center" } },
          fig(columnChart(questionBins(ev), { height: 260, xLabel: "Questions asked", yLabel: "People" }),
            "How many questions each person needed. People whose answers fit one type clearly finish early; people between two types get more questions."),
          h("div", { class: "stack small muted" },
            h("h3", { style: { color: "var(--ink)" } }, "A surprise"),
            h("p", {}, "Asking more questions doesn't always help. Agreement peaks around 10 questions and dips slightly after, because extra answers sometimes pull towards a different type than the hearing test does. Stopping early lost nothing."),
            h("p", {}, "The best fixed order (one order for everyone, chosen from the data) came close to the adaptive one, so much of the gain comes from knowing when to stop, person by person.")))),
      part("Part C · the final test", `${ev.holdout.n} people no model ever saw`,
        h("div", { class: "grid cols-3" },
          result(pct(ev.holdout.agreement), "same type as with their hearing test", `95% range ${pct(ev.holdout.agreement_ci[0])}-${pct(ev.holdout.agreement_ci[1])}`),
          result(ev.holdout.questions.toFixed(1), "questions on average", "with the same stopping rule"),
          result(ev.holdout.hl_auc_at_stop.toFixed(2), "AUC for hearing loss", `${ev.holdout.hl_auc_all_questions.toFixed(2)} if every question is asked`)),
        h("p", { class: "small muted" }, "These people are used by the Replay demo: it interviews one of them with their real answers, then reveals their real audiogram."),
        h("a", { class: "btn small", href: "#/interview?replay=1" }, icon("replay"), "Replay a real case")),
      part("Experiment 1", "Estimating hearing loss before any test",
        h("p", {}, `A logistic regression trained on ${triage.n.toLocaleString()} NHANES adults predicts measured hearing loss (WHO 2021: better-ear 0.5-4 kHz average of 20 dB or worse) from the questionnaire. `
          + `Tested on people it never saw, it scores AUC ${hl.auc.toFixed(2)} (${hl.auc_ci[0].toFixed(2)}-${hl.auc_ci[1].toFixed(2)}), and ${hl.auc_tinnitus.toFixed(2)} among people with tinnitus. `
          + `It is well calibrated: "Likely" (40-70%) was right ${pct(hl.levels[2].observed)} of the time. During the interview, unanswered questions are filled in from the type model, so the estimate is fair at every step.`)),
      part("Validation", "A hearing test that needs half the beeps",
        h("p", {}, "The optional hearing test keeps a probability distribution for the threshold at each pitch and plays the beep it expects to learn the most from. "
          + "In a simulation with 300 virtual listeners built from real audiograms, it needed 36 beeps instead of 77 for the standard clinical method, with smaller errors (2.3 vs. 3.3 dB). "
          + "Its result goes straight into the type model.")),
      part("Rules, not AI", "Safety and clinical features",
        h("p", {}, "Warning signs and clinical features use fixed, published rules, because safety decisions shouldn't depend on a statistical model:"),
        h("ul", {},
          h("li", {}, "NICE guideline NG155 (2020): referral urgency, imaging, hearing aids, psychological therapy, and what not to do (for example, betahistine)."),
          h("li", {}, "Michiels et al. 2018: the international consensus features of somatosensory (jaw and neck) tinnitus."),
          h("li", {}, "Bárány Society 2015: criteria for probable Ménière's disease.")),
        h("p", {}, "Free-text answers are understood on the device by keyword rules with negation handling. Nothing is sent to a server, and the app shows everything it understood so the person can correct it.")),
      part("Limitations", "What this can't do",
        h("ul", {},
          h("li", {}, "Tinnitus and the answers are self-reported. The types describe patterns that occur together, not causes."),
          h("li", {}, "NHANES is a US sample from one point in time. It didn't ask about pulsing, one-sided or jaw-related tinnitus, so those use rules rather than data."),
          h("li", {}, `BIC barely preferred 6 types over 5, and the types are moderately stable (bootstrap adjusted Rand index ${ev.bootstrap_ari.mean.toFixed(2)}). They are tendencies with fuzzy edges.`),
          h("li", {}, "Even with every question answered, the questionnaire matches the hearing-test type only about 3 times in 4. A hearing test is still needed."),
          h("li", {}, "Nothing was tested on patients. A real study would need ethics (IRB) approval and audiologists comparing the profile with their own assessment."))),
      part("Sources", "Data and references",
        h("ul", { class: "small" },
          src("NHANES hearing data (CDC)", "https://wwwn.cdc.gov/nchs/nhanes/"),
          src("NICE guideline NG155: Tinnitus assessment and management (2020)", "https://www.nice.org.uk/guidance/ng155"),
          src("Michiels et al. 2018: diagnostic criteria for somatosensory tinnitus, Trends in Hearing", "https://doi.org/10.1177/2331216518796403"),
          src("Lopez-Escamez et al. 2015: diagnostic criteria for Ménière's disease, Journal of Vestibular Research", "https://doi.org/10.3233/VES-150549"),
          src("Langguth et al. 2017: patterns of hearing loss among tinnitus patients, a latent class analysis, Frontiers in Neurology", "https://doi.org/10.3389/fneur.2017.00046"),
          src("Coles, Lutman & Buffin 2000: guidelines on noise-induced hearing loss (noise notch criteria)", "https://doi.org/10.1046/j.1365-2273.2000.00368.x"),
          src("Bayesian audiometry (Cox & de Vries, 2021)", "https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2021.723348/full"))),
      banner("info", "Your data", "Everything you enter stays in this browser (localStorage). Nothing is uploaded."),
      h("div", {}, h("button", { class: "btn", onclick: () => {
        if (confirm("Delete all your answers and results from this browser?")) {
          store.clear();
          location.hash = "#/";
        }
      } }, icon("trash"), "Delete all my answers"))));
}

const result = (value, unit, note) => h("div", { class: "tile inset" }, h("div", { class: "figure", style: { fontSize: "2.2rem" } }, value), h("div", { class: "small", style: { marginTop: "6px" } }, unit), h("div", { class: "tiny faint" }, note));

// How many people needed each number of questions, under the app's stopping rule (cross-validation).
const questionBins = (ev) => Object.entries(ev.question_counts).map(([q, n]) => ({ label: q, n }));

function src(text, url) {
  return h("li", {}, h("a", { href: url, target: "_blank", rel: "noopener" }, text));
}
