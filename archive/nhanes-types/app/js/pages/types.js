import { audiogramChart, lineChart } from "../charts.js";
import { allModels } from "../models.js";
import { h, label, pct, typeColor } from "../ui.js";

const TRAITS = [
  "Age 60+", "Male", "Rates own hearing 'a little trouble' or worse", "Hard to follow talk in noise (usually/always)", "Tinnitus daily or almost always",
  "Had it 5+ years", "Bothers them at bedtime", "A moderate or big problem", "Loud work (any)", "1,000+ rounds fired",
  "Measured: hearing loss (speech pitches)", "Measured: marked high-pitch loss", "Measured: noise notch", "Measured: ears differ by 15+ dB",
];

export async function render(root) {
  const { types } = await allModels();
  const ev = types.evaluation;
  const focus = new URLSearchParams(location.hash.split("?")[1] ?? "").get("t");
  const sel = ev.selection;
  const best = sel.find((r) => r.k === types.k);

  root.append(
    h("div", { class: "section-head", style: { marginTop: 0 } },
      h("div", {}, label("Found in the data"), h("h1", { style: { marginTop: "12px" } }, "Six types of tinnitus")),
      h("p", { class: "lead", style: { margin: 0 } }, `A latent class analysis of ${types.n.toLocaleString()} US adults with tinnitus, each with a professional hearing test. `
        + "Nobody told the model what the types should be: it found the groups whose answers and hearing results hang together, and the names were added afterwards.")),
    h("div", { class: "grid cols-types" }, types.types.map((t) => card(t))),
    h("div", { class: "grid cols-2 section" },
      h("section", { class: "tile" },
        h("div", { class: "tile-head" }, label("Why six?"), h("span", { class: "tiny faint" }, "lower BIC = better")),
        bicChart(sel, types.k),
        h("p", { class: "small muted" }, `The Bayesian information criterion rewards fit and penalises extra parameters. It was lowest at ${types.k} types, `
          + `only just below 5 (a difference under 1 point), so 5 and 6 types fit about equally well. Six was kept because it separates two clinically different groups of women: mild, unnoticed loss and clear, often uneven loss.`)),
      h("section", { class: "tile" },
        label("How solid are the types?"),
        h("dl", { class: "kv", style: { marginTop: "14px" } },
          h("dt", {}, "Stability"), h("dd", {}, `Refitting on 20 resampled datasets gave an adjusted Rand index of ${ev.bootstrap_ari.mean.toFixed(2)} on average (1 = identical groups, 0 = chance). The broad shape is stable; the exact boundaries move.`),
          h("dt", {}, "Separation"), h("dd", {}, `Entropy R² ${ev.entropy_r2.toFixed(2)}: most people clearly belong to one type, but some sit between two.`),
          h("dt", {}, "Not causes"), h("dd", {}, "Types describe patterns that occur together. They don't prove what caused anyone's tinnitus."),
          h("dt", {}, "Research"), h("dd", {}, "A clinic study used the same method on the audiograms of 2,838 tinnitus patients in Regensburg and found 8 hearing-pattern types (Langguth et al. 2017). This project adds questionnaire answers and uses a national sample rather than clinic patients."))),
    ));
  if (focus) document.getElementById(`type-${focus}`)?.scrollIntoView({ block: "start" });
}

function card(t) {
  const audio = t.audiogram.freqs.map((frequency, i) => ({ frequency, mean: t.audiogram.mean[i], lo: t.audiogram.mean[i] - t.audiogram.sd[i], hi: t.audiogram.mean[i] + t.audiogram.sd[i] }));
  return h("section", { class: "tile type-card", id: `type-${t.id}`, style: { "--c": typeColor(t) } },
    h("div", { class: "head" },
      h("div", {}, label(`${t.id} · ${t.short}`, null), h("h2", {}, t.name)),
      h("div", { style: { textAlign: "right" } }, h("div", { class: "share" }, pct(t.share)), h("div", { class: "tiny faint" }, `of people · avg age ${Math.round(t.age_mean)}`))),
    h("p", { class: "muted", style: { margin: 0 } }, t.summary),
    audiogramChart([{ label: `${t.short}: average measured hearing (band: ±1 SD)`, color: typeColor(t), points: audio }], { height: 210, compact: true }),
    h("div", { class: "trait-list" }, TRAITS.map((name) => {
      const v = t.traits[name];
      return h("div", { class: "trait" }, h("span", {}, name.replace("Measured: ", "Measured · ")),
        h("div", { class: "track hatched" }, h("i", { style: { width: `${Math.max(1, v * 100)}%`, "--c": typeColor(t) } })), h("span", { class: "v" }, pct(v)));
    })),
    h("div", {}, label("What it may mean for care", "slate"), h("ul", { class: "care", style: { marginTop: "10px" } },
      t.care.map((c) => h("li", {}, h("span", {}, c.text), h("span", { class: "ref" }, c.ref))))));
}

function bicChart(sel, k) {
  const rows = sel.filter((r) => r.k > 1);
  const ticks = niceRange(rows.map((r) => r.bic / 1000));
  const best = rows.find((r) => r.k === k);
  return lineChart([{ label: "BIC", color: "var(--slate-ink)", points: rows.map((r) => [r.k, r.bic / 1000]) }], {
    height: 260, x: { label: "Number of types", ticks: rows.map((r) => r.k), tip: (n) => `${n} types` },
    y: { label: "BIC (thousands)", min: ticks[0], max: ticks.at(-1), ticks, format: (v) => v.toFixed(1) },
    marker: { x: k, y: best.bic / 1000, label: `${k} types (lowest)` },
  });
}

function niceRange(values) {
  const lo = Math.floor(Math.min(...values) * 2) / 2;
  const hi = Math.ceil(Math.max(...values) * 2) / 2;
  const out = [];
  for (let v = lo; v <= hi + 1e-9; v += 0.5) out.push(Number(v.toFixed(1)));
  return out;
}
