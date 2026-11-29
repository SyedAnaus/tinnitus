import { SOUNDS } from "../audio/sounds.js";
import { mulberry32, normal } from "../lib/rng.js";
import { banner, h, pct } from "../ui.js";

const MIN_GROUP = 20;

// Simulated example data only: virtual users drawn with the same assumptions as Experiment 3.
function simulatedPool() {
  const random = mulberry32(42);
  const means = [1.0, 1.2, 0.9, 0.8, 1.1];
  return SOUNDS.map((s, i) => {
    const n = 180 + Math.floor(random() * 220);
    let helped = 0;
    for (let u = 0; u < n; u++) if (means[i] + normal(random) * 1.1 + normal(random) * 1.5 >= 1) helped++;
    const p = helped / n;
    const half = 1.96 * Math.sqrt((p * (1 - p)) / n);
    return { name: s.name, n, p, lo: Math.max(0, p - half), hi: Math.min(1, p + half) };
  });
}

export function render(root) {
  const rows = simulatedPool();
  root.append(
    h("h1", {}, "Community"),
    h("p", { class: "lead" }, "Instead of a forum full of \"this cured me\" stories, people can share their results anonymously and the app reports what actually helped people like them, with honest uncertainty."),
    h("div", { class: "stack" },
      banner("prototype", "Design prototype with simulated data", "There are no real users yet. The numbers below come from virtual users, to show how the page would work."),
      h("section", { class: "card stack" },
        h("h2", {}, "What helped people like you"),
        h("div", { class: "row" },
          h("select", { disabled: true, "aria-label": "Age group" }, h("option", {}, "Ages 40-59")),
          h("select", { disabled: true, "aria-label": "Tinnitus type" }, h("option", {}, "Ringing, high pitch")),
          h("span", { class: "small muted" }, "(filters are part of the design)")),
        h("div", { class: "table-wrap" }, h("table", {},
          h("thead", {}, h("tr", {}, h("th", {}, "Sound"), h("th", { class: "num" }, "People"), h("th", {}, "Share who got at least 1 point of relief"))),
          h("tbody", {}, rows.map((r) => h("tr", {},
            h("td", {}, r.name),
            h("td", { class: "num" }, r.n),
            h("td", {}, h("div", { style: { display: "grid", gridTemplateColumns: "1fr 120px", gap: "10px", alignItems: "center" } },
              h("div", { style: { position: "relative", height: "12px", background: "var(--surface-2)", borderRadius: "6px" }, "data-tip": `${r.name}: ${pct(r.p)} (95% range ${pct(r.lo)}-${pct(r.hi)}), ${r.n} people` },
                h("div", { style: { position: "absolute", left: 0, top: 0, bottom: 0, width: `${r.p * 100}%`, background: "var(--series-1)", borderRadius: "6px" } }),
                h("div", { style: { position: "absolute", left: `${r.lo * 100}%`, width: `${(r.hi - r.lo) * 100}%`, top: "-3px", bottom: "-3px", border: "2px solid var(--ink-2)", borderRadius: "4px", opacity: 0.5 } })),
              h("span", { class: "small" }, `${pct(r.p)} (${pct(r.lo)}-${pct(r.hi)})`)))))))),
        h("p", { class: "small muted" }, "The bracket shows the 95% range: with fewer people it gets wider, so small groups can't look more certain than they are.")),
      h("section", { class: "card" },
        h("h2", {}, "Privacy rules"),
        h("ul", { class: "stack", style: { paddingLeft: "20px" } },
          h("li", {}, "Sharing is off unless you turn it on, and you can delete your data at any time."),
          h("li", {}, "Only totals are shown, never individual results, names or messages."),
          h("li", {}, `A group is only shown if it has at least ${MIN_GROUP} people, so nobody can be singled out.`),
          h("li", {}, "No free-text health claims: results come only from ratings collected the same way for everyone."))),
      h("section", { class: "card" },
        h("h2", {}, "Why pooled results beat testimonials"),
        h("p", {}, "Tinnitus often gets better or worse on its own, so one person's story can't show that a sound or product worked. Pooling before-and-after ratings from many people, collected the same way, shows the average effect and how sure we can be about it."),
        h("p", { class: "muted small" }, "In a real version, pooled results could also give the Relief AI a better starting point for new users. That's a hypothesis to test: in our simulation (Experiment 3), an informed start helped only a little."))));
}
