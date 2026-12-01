// The clinician summary: one printable page an audiologist can read in a minute.

import { rangeMeter } from "../charts.js";
import * as I from "../lib/intake.js";
import { evaluateRedFlags } from "../lib/redflags.js";
import { VERDICTS } from "../lib/response.js";
import * as T from "../lib/thi.js";
import { allModels } from "../models.js";
import * as store from "../store.js";
import { banner, chip, h, icon, label, pct } from "../ui.js";

const SIDE = { left: "Left ear", right: "Right ear", both: "Both ears or in the head" };
const DURATION = { lt1m: "Less than 1 month", "1to3m": "1 to 3 months", gt3m: "More than 3 months" };

export async function render(root) {
  const models = await allModels();
  const { response, thi } = models;
  const session = store.get("intake");
  const ready = session?.version === 3 && session.mode !== "replay" && session.order.some((id) => id !== "safety" && id !== "story");
  root.append(h("div", { class: "report-head" },
    h("div", {}, label("Clinician summary"), h("h1", { style: { margin: "12px 0 0" } }, "Sound therapy: likely to help?")),
    h("div", { class: "row no-print" },
      h("a", { class: "btn", href: "#/interview" }, "Back to the interview"),
      h("button", { class: "btn primary", onclick: () => window.print(), disabled: !ready }, icon("printer"), "Print or save as PDF"))));
  if (!ready) {
    root.append(h("div", { class: "section" }, banner("info", "Nothing to summarise yet", "Start the interview first. The summary fills in as questions are answered."),
      h("p", { style: { marginTop: "16px" } }, h("a", { class: "btn primary", href: `#/interview?new=${Date.now()}` }, "Start the interview"))));
    return;
  }
  const openAll = () => root.querySelectorAll("details").forEach((d) => (d.open = true));
  window.addEventListener("beforeprint", openAll);

  const sum = I.summarize(session, models);
  const p = sum.prediction;
  const settled = Boolean(session.stop) || p.settled >= I.STOP_AT;
  const v = VERDICTS[p.leading];
  const flags = evaluateRedFlags(Object.fromEntries((session.safety ?? []).filter((id) => id !== "none").map((id) => [id, "yes"])));
  const date = new Date(session.finished ?? session.started).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const thiText = sum.thiTotal != null ? `${sum.thiTotal} of 100 (${T.grade(sum.thiTotal).label.toLowerCase()} handicap)`
    : `About ${Math.round(sum.thiEstimate.mean)} (likely ${Math.round(sum.thiEstimate.lo)}-${Math.round(sum.thiEstimate.hi)}), estimated from ${sum.itemsAnswered} of 25 items`;
  const answeredItems = T.answered(session.items).sort((a, b) => a - b);
  const distress = session.items[4] === 4 || session.items[22] === 4;
  const ev = response.evaluation;

  root.append(
    h("p", { class: "lead", style: { marginTop: "10px" } }, `Interview on ${date}${session.finished ? "" : " (not finished)"}. Made by a science fair prototype from the patient's own answers: `
      + "a research demonstration of what a short interview can predict, not a clinical recommendation."),
    h("div", { class: "stack section", style: { "--stack": "8px", marginTop: "18px" } },
      flags.length ? flags.map((f) => banner(f.level, f.title, f.advice, f.ref)) : banner("good", "No warning signs reported", "The safety check (NICE NG155 red flags) found nothing that needs urgent care."),
      distress ? banner("consider", "High distress reported", "The patient answered yes to feeling desperate or unable to cope (THI items 5 and 23). Consider asking about mood and psychological support.", "NICE 1.3, 1.5.4") : null),
    h("div", { class: "grid cols-2 section", style: { marginTop: "12px" } },
      h("section", { class: "tile" },
        h("div", { class: "tile-head" }, label("Estimate"), chip(settled ? v.label : `Leaning: ${v.short.toLowerCase()}`, p.leading === "likely" ? "yes" : "")),
        h("div", { class: "row", style: { alignItems: "baseline", gap: "14px" } }, h("span", { class: "figure" }, pct(p.mean)), h("span", { class: "muted" }, `chance of a meaningful THI improvement (7+ points) after 7 days of sound masking`)),
        h("div", { style: { margin: "14px 0 8px" } }, rangeMeter(p)),
        h("p", { class: "small muted" }, `Likely between ${pct(p.lo)} and ${pct(p.hi)} (10th-90th percentile across ${response.ensemble.intercepts.length} versions of the model${sum.asked < sum.possible ? " and the answers not collected" : ""}). ${v.text}`),
        h("p", { class: "tiny faint", style: { margin: 0 } }, `In the study, NOVA-T's verdicts were right ${pct(ev.confidence.reduced.accuracy_decided)} of the time on patients it never trained on, and it gave a verdict for ${pct(ev.confidence.reduced.coverage)} of them.`)),
      h("section", { class: "tile" },
        h("div", { class: "tile-head" }, label("What the patient reported", "slate"), h("span", { class: "tiny faint" }, `${sum.asked} of ${sum.possible} questions`)),
        h("dl", { class: "kv" },
          h("dt", {}, "Age"), h("dd", {}, sum.inputs.age != null ? String(sum.inputs.age) : "Not given"),
          h("dt", {}, "Tinnitus for"), h("dd", {}, DURATION[sum.inputs.duration] ?? (session.stop ? "Not needed" : "Not given")),
          h("dt", {}, "Where"), h("dd", {}, SIDE[sum.inputs.side] ?? (session.stop ? "Not needed" : "Not given")),
          h("dt", {}, "THI"), h("dd", {}, thiText)),
        sum.outOfRange ? h("p", { class: "small", style: { color: "var(--signal-ink)" } }, `Age is outside the study's range (${response.population.age_range.join("-")}).`) : null,
        session.story?.text ? h("div", { style: { marginTop: "14px" } }, h("h3", {}, "In their own words"), h("p", { class: "small muted" }, `"${session.story.text}"`)) : null)),
    answeredItems.length ? h("details", { class: "section" }, h("summary", {}, `THI answers (${answeredItems.length} of 25)`),
      h("div", { class: "table-wrap", style: { marginTop: "10px" } }, h("table", {}, h("tbody", {}, answeredItems.map((i) => itemRow(i)))))) : null,
    h("details", { class: "section" }, h("summary", {}, "How this estimate was made, and its limits"),
      h("div", { class: "stack small muted", style: { marginTop: "10px" } },
        h("p", {}, `Model: penalised logistic regression on 4 readily obtainable characteristics (age, ear, duration, THI), trained on ${response.n} patients who had 7 days of sound masking at one hospital in China (Cai et al. 2017, open data). `
          + `Tested by repeated cross-validation: AUC ${ev.reduced.auc.toFixed(2)}, against ${ev.full.auc.toFixed(2)} for a model that also had the full hearing test and tinnitus matching.`),
        h("p", {}, `Uncertainty: ${response.ensemble.intercepts.length} versions of the model, each trained on resampled patients. A verdict is only given when at least 9 in 10 agree. Questions not asked are filled in with what the study's patients looked like.`),
        h("p", {}, "Limits: one small study, mostly recent-onset tinnitus, one short treatment; the outcome is a 7-point THI change. Nothing here replaces a clinical assessment."))));
  return () => window.removeEventListener("beforeprint", openAll);

  function itemRow(i) {
    const answer = { yes: "Yes", sometimes: "Sometimes", no: "No" }[T.answerOf(session.items[i])];
    return h("tr", {},
      h("td", { class: "mono" }, `${i + 1}${thi.items[i].scale}`),
      h("td", {}, thi.items[i].text),
      h("td", {}, answer),
      h("td", { class: "tiny faint" }, session.sources[`thi${i + 1}`] === "story" ? "from their description" : ""));
  }
}
