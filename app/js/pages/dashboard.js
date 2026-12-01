// The dashboard: the research question, the answer so far, the evidence, and a way into the demo.

import { dotRange, scatter, segmentBar } from "../charts.js";
import { allModels } from "../models.js";
import * as store from "../store.js";
import { auc, chartWidth, h, icon, label, pct, signed } from "../ui.js";

export const ANSWERS = {
  comparable: { head: "Yes: comparable", tone: "good" },
  inconclusive: { head: "Just as accurate here, not yet proven", tone: "info" },
  "full-better": { head: "No: the full work-up predicts better", tone: "warn" },
};

export async function render(root) {
  const { response, interview } = await allModels();
  const ev = response.evaluation;
  const d = ev.delta;
  const conf = ev.confidence;
  const started = store.get("intake")?.order?.length > 2;
  const answer = ANSWERS[d.conclusion];
  const repeatsReduced = Math.round((1 - d.repeats_full_better) * ev.repeats);

  const question = h("section", { class: "tile dq" },
    h("div", { class: "tile-head" }, label("Research question"), h("span", { class: "chip" }, "NOVA-T · science fair 2026")),
    h("p", { class: "dq-text" }, "Can a ", h("em", {}, "few readily obtainable"), " patient characteristics predict who will respond to tinnitus treatment as well as a model given the full clinical work-up?"),
    h("div", { class: "row" },
      h("span", { class: "chip" }, icon("user"), `${response.n} real patients`),
      h("span", { class: "chip" }, icon("wave"), "7 days of sound-masking therapy"),
      h("span", { class: "chip" }, icon("check"), "Responded = THI improved by 7+ points"),
      h("span", { class: "chip" }, `${response.responded} of ${response.n} responded`)));

  const verdict = h("section", { class: "tile slate da" },
    label("What the data says", null),
    h("div", { class: "da-head" }, answer.head),
    h("div", { class: "da-nums" },
      h("div", {}, h("div", { class: "figure" }, auc(ev.reduced.auc)), h("div", { class: "small" }, "reduced · 4 characteristics")),
      h("div", { class: "vs" }, "vs"),
      h("div", {}, h("div", { class: "figure" }, auc(ev.full.auc)), h("div", { class: "small" }, "full · 23 characteristics"))),
    h("p", { class: "small", style: { margin: 0 } },
      `Difference ${signed(d.delta)} AUC (95% interval ${signed(d.ci[0])} to ${signed(d.ci[1])}). `
      + (d.conclusion === "inconclusive"
        ? `To prove it, the whole interval had to stay below +${d.margin.toFixed(2)}, a margin set in advance. It reaches ${signed(d.ci[1])}, so ${response.n} patients aren't enough. `
        : "")
      + `The reduced model scored higher in ${repeatsReduced} of ${ev.repeats} repeated tests.`));

  const aucTile = h("section", { class: "tile dc" },
    h("div", { class: "tile-head" }, label("How well each set of information predicts response"), h("a", { class: "tiny faint", href: "#/method" }, "Method")),
    dotRange([
      { label: "Reduced", sub: "age, ear, duration, THI", value: ev.reduced.auc, lo: ev.reduced.auc_ci[0], hi: ev.reduced.auc_ci[1], color: "var(--reduced)" },
      { label: "Full", sub: "+ 19 clinical measures", value: ev.full.auc, lo: ev.full.auc_ci[0], hi: ev.full.auc_ci[1], color: "var(--full)" },
      { label: "Clinical only", sub: "hearing & tinnitus tests", value: ev.clinical.auc, lo: ev.clinical.auc_ci[0], hi: ev.clinical.auc_ci[1], color: "var(--muted)" },
    ], { xLabel: "AUC on patients the model never trained on, with 95% intervals", width: chartWidth() }),
    h("p", { class: "tiny faint", style: { margin: "8px 0 0" } }, "AUC is the chance that the model ranks a patient who responded above one who didn't: 1.0 is perfect, 0.5 is a coin flip."));

  const r = conf.reduced;
  const f = conf.full;
  const n = r.n_likely + r.n_uncertain + r.n_unlikely;
  const confTile = h("section", { class: "tile dk" },
    h("div", { class: "tile-head" }, label("Confidence"), h("span", { class: "tiny faint" }, "9 in 10 model versions must agree")),
    h("div", { class: "row spread", style: { alignItems: "end" } },
      h("div", {}, h("div", { class: "figure" }, pct(r.accuracy_decided)), h("div", { class: "small muted" }, "of NOVA-T's verdicts were right")),
      h("div", { style: { textAlign: "right" } }, h("div", { class: "figure small-fig" }, pct(r.coverage)), h("div", { class: "small muted" }, "of patients got a verdict"))),
    h("div", { style: { marginTop: "16px" } }, segmentBar([
      { label: "Likely to benefit", value: r.n_likely, kind: "likely" },
      { label: "Can't tell", value: r.n_uncertain, kind: "uncertain" },
      { label: "Unlikely to benefit", value: r.n_unlikely, kind: "unlikely" },
    ], { format: (v) => pct(v / n) })),
    h("p", { class: "small muted", style: { margin: "12px 0 0" } }, `When the versions disagreed it said "can't tell", and those patients really were close to a coin flip (${pct(r.accuracy_uncertain)}). `
      + `The full model gave a verdict for fewer patients (${pct(f.coverage)}), right ${pct(f.accuracy_decided)} of the time.`));

  const pts = response.patients.map((p) => ({ id: p.id, x: p.avg.reduced, y: p.avg.full, yes: p.responded === 1,
    tip: `Patient ${p.id}: ${p.responded ? "responded" : "did not respond"}\nReduced ${pct(p.avg.reduced)}, full ${pct(p.avg.full)}` }));
  const agree = h("a", { class: "tile dg", href: "#/patients" },
    h("div", { class: "tile-head" }, label("Patient by patient"), h("span", { class: "arrow-btn" }, icon("arrow"))),
    h("div", { class: "dg-body" },
      scatter(pts, { size: 220, compact: true, xLabel: "Reduced", yLabel: "Full" }),
      h("div", {},
        h("div", { class: "figure small-fig" }, pct(ev.agreement.same_call)),
        h("p", { class: "small muted", style: { margin: "6px 0 10px" } }, "of patients got the same call from both models"),
        h("div", { class: "legend" }, h("span", { style: { "--c": "var(--yes)" } }, h("i", { class: "dot-key yes" }), "responded"), h("span", {}, h("i", { class: "dot-key no" }), "didn't")))));

  const ad = interview.adaptive;
  const asking = h("section", { class: "tile di" },
    label("The interview", "slate"),
    h("div", {}, h("div", { class: "figure" }, ad.questions.toFixed(1), h("small", {}, `of ${interview.possible_questions} questions`)),
      h("p", { class: "small muted", style: { margin: "8px 0 0" } }, `Tested on ${interview.n} real patients' answers: it reached the same verdict as asking every question ${pct(ad.same_verdict)} of the time, asking the most useful question first and stopping once more answers wouldn't change it.`)));

  const tryIt = h("section", { class: "tile cream dt" },
    label("Try it", null),
    h("div", { class: "serif dt-text" }, "Four easy things. No hearing test."),
    h("div", { class: "stack", style: { "--stack": "8px" } },
      h("a", { class: "btn dark block", href: started ? "#/interview" : `#/interview?new=${Date.now()}` }, started ? "Continue the interview" : "Start the interview", icon("arrow")),
      h("a", { class: "btn block", href: `#/interview?replay=${Date.now()}` }, icon("replay"), "Replay a real patient")));

  const steps = [
    ["Data", `${response.n} patients, their baseline information, and whether 7 days of sound masking helped (Cai et al. 2017, open data).`],
    ["Two models", "The same algorithm twice. One gets 4 readily obtainable characteristics, the other all 23."],
    ["Fair test", `5-fold cross-validation repeated ${ev.repeats} times: every prediction is for a patient the model never trained on.`],
    ["Confidence", "200 versions of the model, each trained on resampled patients. A verdict only when 9 in 10 agree."],
    ["Interview", "A chat that asks the most useful question first and stops when more answers wouldn't change the verdict."],
  ];
  const method = h("section", { class: "tile dm" },
    h("div", { class: "tile-head" }, label("Method in five steps"), h("a", { class: "tiny faint", href: "#/method" }, "Read the method")),
    h("ol", { class: "steps-strip" }, steps.map(([t, x]) => h("li", {}, h("h3", {}, t), h("p", { class: "small muted" }, x)))));

  root.append(h("div", { class: "dash" }, question, verdict, aucTile, confTile, asking, agree, tryIt, method));
}
