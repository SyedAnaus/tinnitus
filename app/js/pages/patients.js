// The 102 real patients: what each model predicted for them without having trained on them, and what happened.

import { audiogramChart, rangeMeter, scatter } from "../charts.js";
import { VERDICTS } from "../lib/response.js";
import { grade } from "../lib/thi.js";
import { allModels } from "../models.js";
import { chip, fill, h, icon, label, pct } from "../ui.js";

const FREQS = [125, 250, 500, 1000, 2000, 4000, 8000];
const SIDE = { left: "Left ear", right: "Right ear", both: "Both ears" };
const DURATION = { lt1m: "Under 1 month", "1to3m": "1-3 months", gt3m: "Over 3 months" };
const AUDIOGRAM = { flat: "Flat", gentle: "Gently sloping (high pitches)", steep: "Steeply sloping (high pitches)", other: "Other shape" };
const PITCH = { low: "Low (0.25-1 kHz)", mid: "Middle (1-4 kHz)", high: "High (4-8 kHz)" };

export async function render(root) {
  const { response } = await allModels();
  const all = response.patients;
  const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
  let outcome = "all";
  let verdict = "all";
  let selected = Number(params.get("p")) || null;

  const right = (p, m) => (p[m].verdict === "likely" && p.responded === 1) || (p[m].verdict === "unlikely" && p.responded === 0);
  const tally = (m) => {
    const decided = all.filter((p) => p[m].verdict !== "uncertain");
    return { decided: decided.length, right: decided.filter((p) => right(p, m)).length };
  };
  const tr = tally("reduced");
  const tf = tally("full");
  const same = all.filter((p) => (p.reduced.mean >= 0.5) === (p.full.mean >= 0.5)).length;

  const filters = h("div", { class: "filters" });
  const chartTile = h("section", { class: "tile pt-chart" });
  const detail = h("section", { class: "tile pt-detail" });
  const table = h("div", { class: "table-wrap" });

  root.append(
    h("div", { class: "section-head", style: { marginTop: 0 } },
      h("div", {}, label("Real patients"), h("h1", { style: { margin: "12px 0 0" } }, `${all.length} patients, two models`)),
      h("p", { class: "lead", style: { margin: 0 } }, "Every dot is a real patient from the study. Each model predicted them without ever training on them; their real outcome is the colour.")),
    h("div", { class: "grid cols-3", style: { marginBottom: "var(--gap)" } },
      stat(`${tr.right} of ${tr.decided}`, "NOVA-T's verdicts right", `It gave a verdict for ${tr.decided} patients and said "can't tell" for ${all.length - tr.decided}.`, "var(--reduced)"),
      stat(`${tf.right} of ${tf.decided}`, "full model's verdicts right", `It gave a verdict for ${tf.decided} patients, with 23 characteristics each.`, "var(--full)"),
      stat(`${same} of ${all.length}`, "same call from both models", "Same side of 50%, from 4 characteristics or from 23.", "var(--muted)")),
    filters,
    h("div", { class: "pt-grid" }, chartTile, detail),
    h("details", { class: "tile section table-details" },
      h("summary", {}, "Table view: the same patients, filtered the same way"), h("div", { style: { marginTop: "12px" } }, table)),
    h("p", { class: "tiny faint" }, `Predictions come from one of the ${response.evaluation.repeats} cross-validation runs: the same versions NOVA-T uses when it replays a patient. `
      + "The dashboard and Method page average all the runs, so their numbers can differ slightly."));

  function visible() {
    return all.filter((p) => (outcome === "all" || (outcome === "yes") === (p.responded === 1)) && (verdict === "all" || p.reduced.verdict === verdict));
  }

  function drawFilters() {
    const group = (name, value, options, set) => h("div", { class: "filter-group", role: "group", "aria-label": name },
      h("span", { class: "tiny faint" }, name),
      options.map(([id, text]) => h("button", { class: "pill", type: "button", "aria-pressed": String(value === id), onclick: () => { set(id); draw(); } }, text)));
    fill(filters,
      group("Outcome", outcome, [["all", "All"], ["yes", "Responded"], ["no", "Didn't respond"]], (v) => { outcome = v; }),
      group("NOVA-T's verdict", verdict, [["all", "All"], ["likely", "Likely"], ["uncertain", "Can't tell"], ["unlikely", "Unlikely"]], (v) => { verdict = v; }));
  }

  function draw() {
    drawFilters();
    const list = visible();
    const pts = list.map((p) => ({ id: p.id, x: p.reduced.mean, y: p.full.mean, yes: p.responded === 1,
      tip: `Patient ${p.id}: ${p.responded ? "responded" : "did not respond"}\nNOVA-T ${pct(p.reduced.mean)} (${VERDICTS[p.reduced.verdict].short}), full ${pct(p.full.mean)} (${VERDICTS[p.full.verdict].short})` }));
    fill(chartTile,
      h("div", { class: "tile-head" }, label("NOVA-T vs the full model"), h("span", { class: "tiny faint" }, `${list.length} shown · select a dot`)),
      scatter(pts, { size: 460, xLabel: "NOVA-T: chance of benefit (4 characteristics)", yLabel: "Full model: chance of benefit (23)", selected, onSelect: (id) => { selected = id; draw(); } }),
      h("div", { class: "legend", style: { marginTop: "6px" } },
        h("span", { style: { "--c": "var(--yes)" } }, h("i", { class: "dot-key yes" }), "responded"), h("span", {}, h("i", { class: "dot-key no" }), "did not respond"),
        h("span", {}, "Shaded corners: both models on the same side of 50%")));
    drawDetail();
    drawTable(list);
  }

  function drawDetail() {
    const p = all.find((x) => x.id === selected);
    if (!p) {
      fill(detail, label("A patient"), h("p", { class: "empty", style: { marginTop: "14px" } }, "Select a dot, or a row in the table, to see one patient: what they told the clinic, what both models predicted, and what really happened."));
      return;
    }
    const model = (name, sub, r, color) => h("div", { class: "pt-model" },
      h("div", { class: "row spread" }, h("div", { class: "row", style: { gap: "8px" } }, h("i", { class: "sw", style: { background: color } }), h("b", {}, name), h("span", { class: "tiny faint" }, sub)),
        h("span", { class: "chip" }, VERDICTS[r.verdict].short)),
      h("div", { class: "row", style: { gap: "12px", alignItems: "center" } }, h("span", { class: "mono", style: { fontSize: "1.4rem" } }, pct(r.mean)), h("div", { style: { flex: 1 } }, rangeMeter(r))));
    const isRight = (m) => p[m].verdict === "uncertain" ? null : right(p, m);
    fill(detail,
      h("div", { class: "tile-head" }, label(`Patient ${p.id}`), chip(p.responded ? "responded" : "did not respond", p.responded ? "yes" : "")),
      h("dl", { class: "kv" },
        h("dt", {}, "Age"), h("dd", {}, String(p.age)),
        h("dt", {}, "Where"), h("dd", {}, SIDE[p.side]),
        h("dt", {}, "How long"), h("dd", {}, DURATION[p.duration]),
        h("dt", {}, "THI score"), h("dd", {}, `${p.thi} (${grade(p.thi).label.toLowerCase()})`)),
      h("div", { class: "stack", style: { "--stack": "12px", marginTop: "16px" } },
        model("NOVA-T", "4 characteristics", p.reduced, "var(--reduced)"),
        model("Full model", "23 characteristics", p.full, "var(--full)")),
      h("p", { class: "small", style: { margin: "12px 0" } }, outcomeText(isRight("reduced"), isRight("full"))),
      h("details", {}, h("summary", {}, "What the full model also saw"),
        h("dl", { class: "kv", style: { marginTop: "10px" } },
          h("dt", {}, "Audiogram shape"), h("dd", {}, AUDIOGRAM[p.audiogram]),
          h("dt", {}, "Hearing, tinnitus ear"), h("dd", {}, `${Math.round(p.pta)} dB HL`),
          h("dt", {}, "Tinnitus pitch"), h("dd", {}, PITCH[p.pitch]),
          h("dt", {}, "Tinnitus loudness"), h("dd", {}, `${Math.round(p.loudness)} dB`),
          h("dt", {}, "Matched with"), h("dd", {}, p.match === "tone" ? "a pure tone" : "a noise band")),
        audiogramChart([
          { label: "Tinnitus ear", color: "var(--reduced)", points: FREQS.map((f, i) => ({ frequency: f, value: p.tin[i] })) },
          { label: "Other ear", color: "var(--full)", dashed: true, points: FREQS.map((f, i) => ({ frequency: f, value: p.oth[i] })) },
        ], { height: 190 })),
      h("a", { class: "btn primary", href: `#/interview?replay=${Date.now()}&case=${p.id}`, style: { marginTop: "14px" } }, icon("replay"), "Replay this patient in the interview"));
  }

  function drawTable(list) {
    const rows = [...list].sort((a, b) => b.reduced.mean - a.reduced.mean);
    fill(table, h("table", {},
      h("thead", {}, h("tr", {}, ["Patient", "Age", "THI", "How long", "NOVA-T", "Verdict", "Full model", "Verdict", "Outcome"].map((t, i) => h("th", { class: i >= 1 && i <= 2 ? "num" : null }, t)))),
      h("tbody", {}, rows.map((p) => h("tr", { class: p.id === selected ? "selected" : null, tabindex: 0, onclick: () => { selected = p.id; draw(); detail.scrollIntoView({ block: "nearest" }); },
        onkeydown: (e) => { if (e.key === "Enter") { selected = p.id; draw(); } } },
      h("td", {}, String(p.id)), h("td", { class: "num" }, String(p.age)), h("td", { class: "num" }, String(p.thi)), h("td", {}, DURATION[p.duration]),
      h("td", { class: "num" }, pct(p.reduced.mean)), h("td", {}, VERDICTS[p.reduced.verdict].short),
      h("td", { class: "num" }, pct(p.full.mean)), h("td", {}, VERDICTS[p.full.verdict].short),
      h("td", {}, p.responded ? "Responded" : "No"))))));
  }

  draw();
}

function outcomeText(r, f) {
  const say = (name, v) => (v == null ? `${name} said it couldn't tell` : v ? `${name} was right` : `${name} was wrong`);
  return `${say("NOVA-T", r)}; ${say("the full model", f)}.`;
}

function stat(value, unit, note, color) {
  return h("section", { class: "tile" },
    h("div", { class: "row", style: { gap: "8px" } }, h("i", { class: "sw", style: { background: color } }), h("span", { class: "label" }, unit)),
    h("div", { class: "figure", style: { fontSize: "2.2rem", margin: "10px 0 6px" } }, value),
    h("p", { class: "small muted", style: { margin: 0 } }, note));
}
