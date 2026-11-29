import { allModels } from "../models.js";
import * as store from "../store.js";
import { banner, h, icon, label, pct, s, typeColor } from "../ui.js";

export async function render(root) {
  const { types, triage } = await allModels();
  const ev = types.evaluation;
  const session = store.get("interview");
  const started = session?.order?.length > 0;
  const total = 2 + types.indicators.filter((i) => i.kind === "question").length;

  root.append(h("div", { class: "hero-grid" },
    h("section", { class: "tile hero" },
      heroArt(),
      h("div", { class: "stack", style: { "--stack": "18px", position: "relative" } },
        label("Science fair project · AI for audiology"),
        h("h1", {}, "Every tinnitus is ", h("em", {}, "different."), " Find out which kind."),
        h("p", { class: "lead" }, "NOVA-T interviews a patient one question at a time, choosing each question to learn the most, and stops as soon as it is sure. "
          + "The audiologist gets a profile: which of six data-driven types of tinnitus it looks like, how sure the model is, and what to check next.")),
      h("div", { class: "row", style: { position: "relative" } },
        h("a", { class: "btn primary big", href: started ? "#/interview" : "#/interview?new=1" }, started ? "Continue the interview" : "Start the interview", icon("arrow")),
        h("a", { class: "btn big", href: "#/interview?replay=1" }, icon("replay"), "Replay a real case"),
        h("a", { class: "btn ghost big", href: "#/about" }, "How it works"))),
    stat(types.n.toLocaleString(), "people with tinnitus", "from the US national health survey (NHANES), each with a professional hearing test, taught the model", "slate"),
    stat(`${ev.chosen.questions.toFixed(1)}`, `of ${total} questions`, `asked on average. It stops when it's ${pct(types.rule.sure)} sure, or when no question would add much`),
    h("section", { class: "tile stat-tile third" },
      label("Checked on people it never saw"),
      h("div", {}, h("div", { class: "figure" }, pct(ev.holdout.agreement)),
        h("p", { class: "small muted", style: { marginTop: "8px" } }, `of ${ev.holdout.n} held-out people got the same type their hearing test points to, after ${ev.holdout.questions.toFixed(1)} questions on average.`))),
    h("section", { class: "tile stat-tile third" },
      label("Hearing loss estimate", "slate"),
      h("div", {}, h("div", { class: "figure" }, ev.holdout.hl_auc_at_stop.toFixed(2), h("small", {}, "AUC")),
        h("p", { class: "small muted", style: { marginTop: "8px" } }, `for measured hearing loss after the short interview, the same as asking every question (${ev.holdout.hl_auc_all_questions.toFixed(2)}). 1.0 is perfect, 0.5 is guessing.`))),
    h("a", { class: "tile cream stat-tile third", href: "#/types" },
      label("Found in the data", null),
      h("div", { class: "row spread", style: { alignItems: "end" } },
        h("div", {}, h("div", { class: "figure" }, "6 types"), h("p", { class: "small", style: { marginTop: "8px", opacity: 0.75 } }, "discovered by latent class analysis, not invented by hand")),
        h("span", { class: "arrow-btn" }, icon("arrow")))),
    h("section", { class: "tile wide" },
      h("div", { class: "tile-head" }, label("The six types"), h("a", { class: "tiny faint", href: "#/types" }, "Explore")),
      h("div", { class: "type-strip" }, types.types.map((t) =>
        h("a", { class: "type-pill", href: `#/types?t=${t.id}`, style: { "--c": typeColor(t) } }, h("i", { class: "dot" }), h("b", {}, t.name), h("span", { class: "mono" }, pct(t.share)),
          h("div", { class: "track hatched" }, h("i", { style: { width: `${t.share * 100 / 0.3}%` } })))))),
    h("section", { class: "tile wide" },
      h("div", { class: "tile-head" }, label("How a session works")),
      h("ol", { class: "flow" },
        step("Safety check", "Warning signs from the NICE tinnitus guideline come first, as fixed rules, not AI."),
        step("In your own words", "Describe it however you like. NOVA-T picks out what it can, on this device, and won't ask again."),
        step("Adaptive questions", "Each question is the one expected to tell it the most about the type. It stops when it's sure."),
        step("Clinical questions", "Pulsing, one-sided, jaw or neck, dizziness: published criteria flag what a clinician should check."),
        step("Clinician summary", "A one-page profile with next steps tied to NICE recommendations. Add a hearing test to sharpen it.")))),
  h("div", { class: "section" }, banner("info", "A prototype, not a medical device",
    `This is a science fair project. It doesn't diagnose tinnitus or hearing loss. It shows how machine learning could help an audiologist arrive better informed. The hearing-loss model scores AUC ${triage.targets.hearing_loss.auc.toFixed(2)} on people it never saw; the types model and its limits are explained under How it works. Answers stay in this browser.`)));
}

function stat(value, unit, text, square) {
  return h("section", { class: "tile stat-tile" },
    label(unit === "people with tinnitus" ? "Real data" : "Short interview", square),
    h("div", {}, h("div", { class: "figure" }, value, h("small", {}, unit)), h("p", { class: "small muted", style: { marginTop: "8px" } }, text)));
}

const step = (title, text) => h("li", {}, h("div", {}, h("h3", { style: { margin: "0 0 2px" } }, title), h("div", { class: "small muted" }, text)));

// Concentric arcs, like sound spreading from a source.
function heroArt() {
  const g = s("svg", { class: "hero-art", viewBox: "0 0 360 360", "aria-hidden": "true" });
  for (let i = 0; i < 7; i++) {
    g.append(s("circle", { cx: 300, cy: 60, r: 40 + i * 38, fill: "none", stroke: i === 2 ? "var(--signal)" : "var(--line-strong)", "stroke-width": i === 2 ? 2 : 1 }));
  }
  g.append(s("line", { x1: 300, y1: 60, x2: 80, y2: 300, stroke: "var(--line-strong)" }));
  g.append(s("circle", { cx: 300, cy: 60, r: 6, fill: "var(--signal)" }));
  return g;
}
