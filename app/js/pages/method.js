// How NOVA-T was built and tested, in numbered steps (the same structure as the project book).

import { calibrationChart, columnChart, deltaChart, dotRange, lineChart, segmentBar } from "../charts.js";
import { allModels } from "../models.js";
import * as store from "../store.js";
import { auc, chartWidth, banner, h, icon, label, pct, signed } from "../ui.js";

export async function render(root) {
  const { response, interview } = await allModels();
  const ev = response.evaluation;
  const d = ev.delta;
  const sec = ev.secondary;
  const part = (n, title, ...body) => h("section", { class: "tile stack method-part" }, label(`${String(n).padStart(2, "0")} · ${title}`), ...body);
  const fig = (node, caption) => h("figure", { style: { margin: "4px 0 0" } }, node, h("figcaption", { class: "tiny faint", style: { marginTop: "6px" } }, caption));
  const chips = (list) => h("div", { class: "row" }, list.map((t) => h("span", { class: "chip" }, t)));

  root.append(
    label("Method"),
    h("h1", { style: { marginTop: "12px" } }, "How NOVA-T was built and tested"),
    h("p", { class: "lead" }, "The aim isn't the most accurate model possible. It's to find out whether most of the information that predicts treatment response is already in a few things any patient can tell you."),
    h("div", { class: "stack section", style: { "--stack": "12px" } },

      part(1, "The question",
        h("h2", {}, "Reduced vs full information"),
        h("p", {}, h("b", {}, "Research question: "), "can a reduced set of readily obtainable baseline characteristics predict individual tinnitus treatment response comparably to a model that uses the full set of clinical baseline information?"),
        h("p", {}, h("b", {}, "Hypothesis: "), `the reduced model's AUC will be within ${d.margin.toFixed(2)} of the full model's. This margin was fixed before the comparison was run: the reduced model counts as "comparable" if the upper end of the 95% interval for the full model's advantage is below +${d.margin.toFixed(2)}.`)),

      part(2, "The data",
        h("h2", {}, `${response.n} patients who had sound therapy`),
        h("p", {}, `Cai et al. (2017, BMJ Open) published anonymous records of ${response.n} patients at Sun Yat-sen Memorial Hospital, China. Each had tinnitus for more than 2 weeks and sensorineural hearing loss. `
          + "Before treatment, each answered the Tinnitus Handicap Inventory (THI: 25 questions, 0-100) and had a full hearing test and tinnitus pitch and loudness matching. Then they had 7 days of sound masking: noise through headphones, 4-6 times a day."),
        h("p", {}, h("b", {}, "Outcome: "), `"responded" means the THI improved by 7 points or more after the 7 days (the study's definition). ${response.responded} of ${response.n} responded.`),
        h("div", { class: "callout" },
          h("h3", {}, "Cleaning decisions, made before modelling"),
          h("ul", { class: "small" },
            h("li", {}, "A 1-10 rating in the file (VASpre) was left out: the paper never defines it, and it correlates 0.96 with the THI, so it adds nothing new."),
            h("li", {}, "Sex is only in the file as a summary table, not per patient, so neither model can use it."),
            h("li", {}, "Five patients have exactly the same audiogram, which looks like a copying error. They were kept, and a check without them is under step 5."))),
        h("p", { class: "small muted" }, "A second open dataset was used only for the interview (step 7): 123 patients at Korean medicine clinics who answered every THI question (Cheon 2024). It has no treatment outcome.")),

      part(3, "Two models, one difference",
        h("h2", {}, "The same algorithm, different information"),
        h("div", { class: "grid cols-2" },
          h("div", { class: "callout reduced" }, h("h3", {}, "Reduced: 4 characteristics"), h("p", { class: "small muted" }, "Things a patient can tell you in a minute or two, with no equipment."),
            chips(["Age", "Which ear", "How long they've had it", "THI questionnaire score"])),
          h("div", { class: "callout full" }, h("h3", {}, "Full: 23 characteristics"), h("p", { class: "small muted" }, "The same 4, plus the clinical work-up: a sound booth, an audiometer and a trained tester."),
            chips(["+ audiogram shape", "+ hearing threshold of the tinnitus ear", "+ tinnitus pitch match", "+ loudness match", "+ match type", "+ 14 single-frequency thresholds"]))),
        h("p", {}, "Both are logistic regression with a penalty that keeps coefficients small (L2), its strength chosen by an inner cross-validation on the training patients only. Logistic regression was chosen because every coefficient can be read and explained. A random forest was also tried as a check (step 5).")),

      part(4, "A fair test",
        h("h2", {}, "Never graded on a patient it learned from"),
        h("p", {}, `5-fold cross-validation: the patients are split into 5 groups; each model trains on 4 and predicts the 5th, until every patient has a prediction from a model that never saw them. This was repeated ${ev.repeats} times with different random splits, and both models always got the same splits, so the comparison is paired.`),
        h("p", {}, "The 95% intervals come from 2,000 bootstrap resamples of the patients. AUC measures how well a model ranks patients: the chance it scores a random responder above a random non-responder (1.0 perfect, 0.5 a coin flip).")),

      part(5, "Results",
        h("h2", {}, ANSWER[d.conclusion]),
        fig(dotRange([
          { label: "Reduced", sub: "4 characteristics", value: ev.reduced.auc, lo: ev.reduced.auc_ci[0], hi: ev.reduced.auc_ci[1], color: "var(--reduced)" },
          { label: "Full", sub: "23 characteristics", value: ev.full.auc, lo: ev.full.auc_ci[0], hi: ev.full.auc_ci[1], color: "var(--full)" },
          { label: "Clinical work-up only", sub: "19 characteristics", value: ev.clinical.auc, lo: ev.clinical.auc_ci[0], hi: ev.clinical.auc_ci[1], color: "var(--muted)" },
        ], { xLabel: "AUC on patients the model never trained on (95% interval)", width: chartWidth() }),
        "The clinical measurements on their own predicted response little better than a coin flip."),
        fig(deltaChart(d), `Full minus reduced: ${signed(d.delta)} (95% interval ${signed(d.ci[0])} to ${signed(d.ci[1])}). The interval crosses the pre-set margin, so the result is "as good in this data" rather than proven: `
          + `ruling out a +${d.margin.toFixed(2)} advantage needs more patients. The reduced model scored higher in ${Math.round((1 - d.repeats_full_better) * ev.repeats)} of the ${ev.repeats} repeated tests.`),
        h("div", { class: "grid cols-2" },
          fig(calibrationChart([
            { label: `Reduced (slope ${ev.reduced.calibration.slope.toFixed(2)})`, color: "var(--reduced)", bins: ev.reduced.calibration.bins },
            { label: `Full (slope ${ev.full.calibration.slope.toFixed(2)})`, color: "var(--full)", bins: ev.full.calibration.bins },
          ], { width: 480 }), "Calibration: when a model says 70%, about 70% should respond. A slope of 1.00 is perfect; both are close."),
          fig(lineChart([
            { label: "Full (23)", color: "var(--full)", points: ev.learning.full.map((p) => [p.size, p.auc]) },
            { label: "Reduced (4)", color: "var(--reduced)", points: ev.learning.reduced.map((p) => [p.size, p.auc]) },
          ], { height: 300, width: 480, x: { label: "Patients the model trained on", ticks: ev.learning.reduced.map((p) => p.size), tip: (v) => `${v} patients` },
            y: { label: "AUC on unseen patients", min: 0.5, max: 0.75, ticks: [0.5, 0.55, 0.6, 0.65, 0.7, 0.75], format: (v) => v.toFixed(2) } }),
          "Learning curve: with few patients the full model does worse, because it has more to learn from the same data. It is still catching up at 81 patients, so with many more patients it might pull ahead.")),
        h("h3", { style: { marginTop: "10px" } }, "Where the information is"),
        h("div", { class: "table-wrap" }, h("table", {},
          h("thead", {}, h("tr", {}, h("th", {}, "Model"), h("th", { class: "num" }, "Characteristics"), h("th", { class: "num" }, "AUC"), h("th", { class: "num" }, "95% interval"))),
          h("tbody", {},
            ladderRow("THI questionnaire alone", sec.thi_only),
            ladderRow("Age + THI", sec.age_thi),
            ladderRow("Reduced: age, ear, duration, THI", { characteristics: 4, auc: ev.reduced.auc, auc_ci: ev.reduced.auc_ci }, true),
            ladderRow("Age + audiogram shape + THI (the variables Cai et al. found significant)*", sec.published),
            ladderRow("Full without the 14 single-frequency thresholds", sec.full_summary),
            ladderRow("Full", { characteristics: 23, auc: ev.full.auc, auc_ci: ev.full.auc_ci }, true)))),
        h("p", { class: "small muted" }, "Most of the information is in the THI score; age adds some. One clinical measure, the audiogram's shape, may add more (0.76), but *those three were picked by the original authors using these same patients, so that number is probably too optimistic until it is tested on new patients."),
        h("h3", {}, "Robustness checks"),
        h("div", { class: "table-wrap" }, h("table", {},
          h("thead", {}, h("tr", {}, h("th", {}, "Check"), h("th", { class: "num" }, "Reduced"), h("th", { class: "num" }, "Full"), h("th", { class: "num" }, "Full − reduced"))),
          h("tbody", {}, ev.sensitivity.map((s) => h("tr", {}, h("td", {}, s.text), h("td", { class: "num" }, auc(s.auc_reduced)), h("td", { class: "num" }, auc(s.auc_full)),
            h("td", { class: "num" }, `${signed(s.delta)}${s.ci ? ` (${signed(s.ci[0])} to ${signed(s.ci[1])})` : ""}`)))))),
        h("p", { class: "small muted" }, "The answer held in every check except one: the full model without the single-frequency thresholds came out slightly ahead (+0.03). The extra thresholds add more noise than information for 102 patients.")),

      part(6, "Confidence",
        h("h2", {}, "Knowing when not to answer"),
        h("p", {}, `Every prediction comes from ${response.ensemble.intercepts.length} versions of the model, each trained on a bootstrap resample of the patients. Their spread is the uncertainty. NOVA-T only gives a verdict ("likely" or "unlikely to benefit") when at least ${Math.round(response.agree * 10)} in 10 versions are on the same side of 50%. Otherwise it says it can't tell.`),
        h("div", { class: "grid cols-2" },
          confBlock("Reduced (NOVA-T)", ev.confidence.reduced),
          confBlock("Full model", ev.confidence.full)),
        h("p", { class: "small muted" }, `Checked on patients the models never trained on (${ev.conf_repeats} cross-validation runs). The reduced model gave a verdict for more patients with about the same accuracy. When it said "can't tell", those patients really were close to a coin flip.`)),

      part(7, "The interview",
        h("h2", {}, "Asking only what's needed"),
        h("p", {}, "The chat collects the reduced model's 4 characteristics, including the 25 THI questions. Before each question it works out, for every question it could ask, how likely the answer is to settle the final verdict, and asks the best one (age always comes first). "
          + `Unanswered questions are filled in with what the study's patients looked like, so the prediction is fair at every step. It stops when it is ${pct(interview.stop_at)} sure more answers wouldn't change the verdict.`),
        h("p", {}, "THI questions come in the order that predicts the rest best, learned from 123 patients who answered all 25 (Cheon 2024); the unanswered ones are estimated with a range (a multivariate normal model, its ranges widened until they held the true total 80% of the time)."),
        h("div", { class: "grid cols-3" },
          result(interview.adaptive.questions.toFixed(1), `questions on average, out of ${interview.possible_questions}`, `median ${interview.adaptive.questions_median}`),
          result(pct(interview.adaptive.same_verdict, 1), "same verdict as asking everything", `95% interval ${pct(interview.adaptive.same_verdict_ci[0])}-${pct(interview.adaptive.same_verdict_ci[1])}`),
          result(interview.fixed.questions.toFixed(1), "questions in a fixed order", `same stopping rule; same verdict ${pct(interview.fixed.same_verdict, 1)}`)),
        h("div", { class: "grid cols-2" },
          fig(columnChart(Array.from({ length: 28 }, (_, i) => ({ label: String(i + 1), n: interview.adaptive.question_counts[i + 1] ?? 0 })),
            { height: 260, width: 480, xLabel: "Questions asked", yLabel: "Patients" }), `How many questions each of the ${interview.n} patients needed. Clear cases finish early; borderline ones get more.`),
          fig(lineChart([
            { label: "Printed order", color: "var(--muted)", points: interview.thi_prediction.standard.filter((r) => r.k <= 20).map((r) => [r.k, r.mae]) },
            { label: "Learned order", color: "var(--reduced)", points: interview.thi_prediction.learned.filter((r) => r.k <= 20).map((r) => [r.k, r.mae]) },
          ], { height: 260, width: 480, x: { label: "THI questions answered", ticks: [0, 5, 10, 15, 20], tip: (v) => `${v} answered` },
            y: { label: "Average error (points)", min: 0, max: 22, ticks: [0, 5, 10, 15, 20], format: (v) => v.toFixed(0) } }),
          "How far off the predicted THI total is after a few questions, for patients the order wasn't learned from. The learned order gets there faster.")),
        h("p", { class: "small muted" }, `These ${interview.n} patients were older and had tinnitus for longer than the hospital patients, so most were "unlikely" or "can't tell" (with every question: ${interview.verdicts_with_every_question.likely} likely, ${interview.verdicts_with_every_question.uncertain} can't tell, ${interview.verdicts_with_every_question.unlikely} unlikely). The test checks that stopping early gives the same answer, not that the answer is right; that was step 5's job.`)),

      part(8, "Compared with rules of thumb",
        h("h2", {}, "Is a model needed at all?"),
        h("p", {}, "A model was also compared with simple rules a clinician might use. None of these was fitted to the data."),
        h("div", { class: "table-wrap" }, h("table", {},
          h("thead", {}, h("tr", {}, h("th", {}, "Rule"), h("th", { class: "num" }, "Right"), h("th", { class: "num" }, "Responders found"), h("th", { class: "num" }, "Non-responders cleared"))),
          h("tbody", {}, ev.rules.map((r) => h("tr", {}, h("td", {}, r.text), h("td", { class: "num" }, pct(r.accuracy)), h("td", { class: "num" }, pct(r.sensitivity)), h("td", { class: "num" }, pct(r.specificity)))),
            h("tr", { class: "selected" }, h("td", {}, "Reduced model, cut at 50%"), h("td", { class: "num" }, pct(ev.reduced.accuracy)), h("td", { class: "num" }, "-"), h("td", { class: "num" }, "-"))))),
        h("p", {}, "Honest answer: a single THI cut-off (38 or more) was right about as often as the model. That supports the main finding: the information is in the questionnaire, not in the clinical tests. What the model adds is a probability for each person, a range, and knowing when it can't tell.")),

      part(9, "Limitations",
        h("ul", {},
          h("li", {}, `${response.n} patients from one hospital in China, most with tinnitus for under a month. Results may not hold for long-standing tinnitus or other countries.`),
          h("li", {}, "The treatment was 7 days of sound masking, and the outcome a single THI change. Other treatments (hearing aids, CBT) may depend on different things."),
          h("li", {}, "The groups are exactly 51 and 51 and exactly balanced by ear, which suggests the patients were selected, so the 50% response rate may not be the real-world rate."),
          h("li", {}, "Patients with higher THI scores have more room to improve by 7 points, so part of the THI's predictive power is built into the outcome."),
          h("li", {}, "With 102 patients, the comparison can't rule out a full-model advantage of up to 0.07 AUC. A larger study is needed."),
          h("li", {}, "Nothing was tested on new patients or audiologists. That would need ethics (IRB) approval."))),

      part(10, "Sources and data",
        h("ul", { class: "small" },
          src("Cai Y, Zhou Q, Yang H, et al. Logistic regression analysis of factors influencing the effectiveness of intensive sound masking therapy in patients with tinnitus. BMJ Open 2017;7:e018050", "https://doi.org/10.1136/bmjopen-2017-018050"),
          src("Data: Cai et al., Dryad, doi:10.5061/dryad.6c1s4 (CC0)", "https://doi.org/10.5061/dryad.6c1s4"),
          src("Cheon Y. Dataset for the study on tinnitus and associated factors in Korean traditional medicine clinics. Zenodo 2024 (CC BY 4.0)", "https://doi.org/10.5281/zenodo.11634886"),
          src("Newman CW, Jacobson GP, Spitzer JB. Development of the Tinnitus Handicap Inventory. Arch Otolaryngol Head Neck Surg 1996", "https://doi.org/10.1001/archotol.1996.01890140029007"),
          src("McCombe A, et al. Guidelines for the grading of tinnitus severity. Clin Otolaryngol 2001", "https://doi.org/10.1046/j.1365-2273.2001.00490.x"),
          src("NICE guideline NG155: Tinnitus assessment and management (2020), for the safety check", "https://www.nice.org.uk/guidance/ng155"),
          src("Grove WM, et al. Clinical versus mechanical prediction: a meta-analysis. Psychol Assess 2000", "https://doi.org/10.1037/1040-3590.12.1.19"))),

      banner("info", "Your data", "Everything you type stays in this browser (localStorage). Nothing is uploaded, and no AI service is called."),
      h("div", {}, h("button", { class: "btn", onclick: () => {
        if (confirm("Delete all your answers from this browser?")) {
          store.clear();
          location.hash = "#/";
        }
      } }, icon("trash"), "Delete all my answers"))));

  function ladderRow(name, r, strong = false) {
    return h("tr", { class: strong ? "selected" : null }, h("td", {}, name), h("td", { class: "num" }, String(r.characteristics)), h("td", { class: "num" }, auc(r.auc)),
      h("td", { class: "num" }, `${auc(r.auc_ci[0])}-${auc(r.auc_ci[1])}`));
  }
}

const ANSWER = {
  comparable: "The reduced model was comparable",
  inconclusive: "Just as accurate in this data, not yet proven",
  "full-better": "The full work-up predicted better",
};

function confBlock(name, c) {
  const n = c.n_likely + c.n_uncertain + c.n_unlikely;
  return h("div", { class: "callout" },
    h("div", { class: "row spread" }, h("h3", { style: { margin: 0 } }, name), h("span", { class: "mono small" }, `right ${pct(c.accuracy_decided)} when it answered`)),
    h("div", { style: { marginTop: "12px" } }, segmentBar([
      { label: "Likely", value: c.n_likely, kind: "likely" },
      { label: "Can't tell", value: c.n_uncertain, kind: "uncertain" },
      { label: "Unlikely", value: c.n_unlikely, kind: "unlikely" },
    ], { format: (v) => pct(v / n) })));
}

const result = (value, unit, note) => h("div", { class: "tile inset" }, h("div", { class: "figure", style: { fontSize: "2.1rem" } }, value), h("div", { class: "small", style: { marginTop: "6px" } }, unit), h("div", { class: "tiny faint" }, note));

function src(text, url) {
  return h("li", {}, h("a", { href: url, target: "_blank", rel: "noopener" }, text));
}
