// SVG and HTML charts. Colours are CSS variables, so every chart follows the light/dark theme.
// Marks carry data-tip text, which ui.enableTooltips() shows on hover or keyboard focus. Every number a tooltip
// shows is also printed nearby or in a table, so nothing depends on hovering.
//
// Colours (validated for colour-blind separation and contrast in both themes):
//   --reduced  orange  NOVA-T's reduced model (4 readily obtainable characteristics)
//   --full     blue    the full model (23 characteristics)
//   --yes      teal    responded / likely to benefit
//   --ink-2    grey    did not respond / unlikely; --muted for the clinical-only model and context

import { h, hz, pct, s } from "./ui.js";

const W = 640;

const scale = ([d0, d1], [r0, r1]) => (v) => r0 + ((v - d0) * (r1 - r0)) / (d1 - d0);
const axisTitle = (svg, x, y, text, rotate = false) => svg.append(s("text", rotate
  ? { x, y, "text-anchor": "middle", transform: `rotate(-90 ${x} ${y})` }
  : { x, y, "text-anchor": "middle" }, text));

// Horizontal dot-and-whisker rows: a value with its 95% interval, e.g. AUC by model.
// rows: [{ label, sub?, value, lo, hi, color }]
// On a narrow screen (width < 480) the sub-labels are left out and every other tick is labelled, so text stays readable.
export function dotRange(rows, { min = 0.3, max = 1, ticks = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], reference = 0.5, referenceLabel = "coin flip",
  format = (v) => v.toFixed(2), xLabel = "", height = null, width = W } = {}) {
  const narrow = width < 480;
  const m = { top: 18, right: 46, bottom: xLabel ? 44 : 26, left: narrow ? 104 : 178 };
  const rowH = narrow ? 40 : 46;
  const H = height ?? m.top + m.bottom + rows.length * rowH;
  const x = scale([min, max], [m.left, width - m.right]);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} ${H}`, role: "img", "aria-label": rows.map((r) => `${r.label}: ${format(r.value)} (${format(r.lo)} to ${format(r.hi)})`).join("; ") });
  rows = narrow ? rows.map((r) => ({ ...r, sub: null })) : rows;
  ticks = narrow ? ticks.filter((_, i) => i % 2 === 0) : ticks;
  for (const t of ticks) {
    svg.append(s("line", { class: "grid", x1: x(t), x2: x(t), y1: m.top - 6, y2: H - m.bottom }));
    svg.append(s("text", { x: x(t), y: H - m.bottom + 17, "text-anchor": "middle" }, t.toFixed(1)));
  }
  if (reference != null) {
    svg.append(s("line", { class: "axis", x1: x(reference), x2: x(reference), y1: m.top - 10, y2: H - m.bottom }));
    svg.append(s("text", { x: x(reference) + 5, y: m.top - 2 }, referenceLabel));
  }
  rows.forEach((r, i) => {
    const cy = m.top + i * rowH + rowH / 2;
    svg.append(s("text", { class: "row-label", x: m.left - 14, y: cy - (r.sub ? 2 : -4), "text-anchor": "end" }, r.label));
    if (r.sub) svg.append(s("text", { x: m.left - 14, y: cy + 13, "text-anchor": "end" }, r.sub));
    svg.append(s("line", { x1: x(r.lo), x2: x(r.hi), y1: cy, y2: cy, stroke: r.color, "stroke-width": 2.5, "stroke-linecap": "round" }));
    svg.append(s("circle", { class: "mark", cx: x(r.value), cy, r: 7, fill: r.color, stroke: "var(--surface)", "stroke-width": 2, tabindex: 0,
      "data-tip": `${r.label}\n${format(r.value)} (95% interval ${format(r.lo)} to ${format(r.hi)})` }));
    svg.append(s("text", { class: "value-label", x: x(r.hi) + 8, y: cy + 4 }, format(r.value)));
  });
  if (xLabel) axisTitle(svg, (m.left + width - m.right) / 2, H - 8, narrow ? xLabel.replace(/ \(.*\)$|, with .*$/, "") : xLabel);
  return svg;
}

// A probability on a 0-100% track: a shaded 10-90% range, a marker at the average and a tick at 50%.
export function rangeMeter({ mean, lo, hi }, { label = "Chance of benefit" } = {}) {
  const wrap = h("div", { class: "range-meter", role: "img", "aria-label": `${label}: ${pct(mean)}, likely between ${pct(lo)} and ${pct(hi)}` });
  wrap.append(
    h("div", { class: "rm-track hatched" },
      h("i", { class: "rm-band", style: { left: `${lo * 100}%`, width: `${Math.max(0.6, (hi - lo) * 100)}%` } }),
      h("i", { class: "rm-mid" }),
      h("i", { class: "rm-mark", style: { left: `${mean * 100}%` } })),
    h("div", { class: "rm-scale" }, h("span", {}, "0%"), h("span", {}, "50%"), h("span", {}, "100%")));
  return wrap;
}

// Scatter of two predictions per patient (x: reduced model, y: full model). Responders are filled teal dots,
// non-responders hollow grey rings (shape and colour both encode the outcome).
// points: [{ id, x, y, yes, tip }]
export function scatter(points, { size = 380, xLabel, yLabel, selected = null, onSelect = null, compact = false } = {}) {
  const m = compact ? { top: 8, right: 10, bottom: 30, left: 34 } : { top: 12, right: 14, bottom: 46, left: 52 };
  const S = size;
  const x = scale([0, 1], [m.left, S - m.right]);
  const y = scale([0, 1], [S - m.bottom, m.top]);
  const svg = s("svg", { class: "chart scatter", viewBox: `0 0 ${S} ${S}`, role: "img", "aria-label": `${xLabel} against ${yLabel}, one dot per patient` });
  svg.append(s("rect", { class: "quad", x: x(0.5), y: y(1), width: x(1) - x(0.5), height: y(0.5) - y(1) }));
  svg.append(s("rect", { class: "quad", x: x(0), y: y(0.5), width: x(0.5) - x(0), height: y(0) - y(0.5) }));
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    svg.append(s("line", { class: "grid", x1: x(t), x2: x(t), y1: y(0), y2: y(1) }));
    svg.append(s("line", { class: "grid", x1: x(0), x2: x(1), y1: y(t), y2: y(t) }));
    if (!compact || t === 0 || t === 0.5 || t === 1) {
      svg.append(s("text", { x: x(t), y: S - m.bottom + 16, "text-anchor": "middle" }, pct(t)));
      svg.append(s("text", { x: m.left - 7, y: y(t) + 4, "text-anchor": "end" }, pct(t)));
    }
  }
  svg.append(s("line", { class: "axis", x1: x(0), y1: y(0), x2: x(1), y2: y(1) }));
  if (!compact) {
    svg.append(s("text", { x: x(0.98), y: y(0.98) + 14, "text-anchor": "end" }, "both agree"));
    axisTitle(svg, (m.left + S - m.right) / 2, S - 8, xLabel);
    axisTitle(svg, 14, (m.top + S - m.bottom) / 2, yLabel, true);
  }
  // Non-responders first, so the filled responders sit on top.
  for (const p of [...points].sort((a, b) => Number(a.yes) - Number(b.yes))) {
    const g = s("g", { class: `pt${p.id === selected ? " selected" : ""}`, tabindex: onSelect ? 0 : -1, "data-tip": p.tip, role: onSelect ? "button" : null,
      "aria-label": onSelect ? p.tip.replace(/\n/g, ". ") : null });
    g.append(s("circle", { class: "hit", cx: x(p.x), cy: y(p.y), r: compact ? 7 : 12 }));
    g.append(s("circle", { class: p.yes ? "dot yes" : "dot no", cx: x(p.x), cy: y(p.y), r: compact ? 3.6 : 5 }));
    if (onSelect) {
      g.addEventListener("click", () => onSelect(p.id));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(p.id); } });
    }
    svg.append(g);
  }
  return svg;
}

// The difference between two AUCs with its 95% interval, against a pre-set margin.
export function deltaChart({ delta, ci, margin }) {
  const m = { top: 30, right: 18, bottom: 50, left: 18 };
  const H = 150;
  const lim = Math.max(0.15, Math.ceil(Math.max(Math.abs(ci[0]), Math.abs(ci[1]), margin) * 20) / 20 + 0.03);
  const x = scale([-lim, lim], [m.left, W - m.right]);
  const cy = m.top + 34;
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `Difference in AUC, full minus reduced: ${delta.toFixed(3)}, 95% interval ${ci[0].toFixed(3)} to ${ci[1].toFixed(3)}; pre-set margin ${margin}` });
  svg.append(s("rect", { class: "zone", x: x(margin), y: m.top, width: x(lim) - x(margin), height: H - m.top - m.bottom }));
  svg.append(s("text", { x: x(margin) + 6, y: m.top + 14 }, "full model clearly better"));
  for (let t = -Math.floor(lim * 20) / 20; t <= lim + 1e-9; t += 0.05) {
    svg.append(s("line", { class: "grid", x1: x(t), x2: x(t), y1: m.top, y2: H - m.bottom }));
    svg.append(s("text", { x: x(t), y: H - m.bottom + 16, "text-anchor": "middle" }, `${t > 0.001 ? "+" : ""}${t.toFixed(2)}`));
  }
  svg.append(s("line", { class: "axis", x1: x(0), x2: x(0), y1: m.top - 8, y2: H - m.bottom }));
  svg.append(s("line", { x1: x(margin), x2: x(margin), y1: m.top - 8, y2: H - m.bottom, stroke: "var(--signal)", "stroke-width": 1.5 }));
  svg.append(s("text", { x: x(margin), y: m.top - 12, "text-anchor": "middle", style: "fill: var(--ink)" }, `margin +${margin.toFixed(2)}`));
  svg.append(s("line", { x1: x(ci[0]), x2: x(ci[1]), y1: cy, y2: cy, stroke: "var(--ink)", "stroke-width": 2.5, "stroke-linecap": "round" }));
  svg.append(s("circle", { class: "mark", cx: x(delta), cy, r: 7, fill: "var(--ink)", stroke: "var(--surface)", "stroke-width": 2, tabindex: 0,
    "data-tip": `Full minus reduced: ${delta >= 0 ? "+" : ""}${delta.toFixed(3)}\n95% interval ${ci[0].toFixed(3)} to ${ci[1].toFixed(3)}` }));
  svg.append(s("text", { x: x(-lim) + 4, y: H - 10 }, "← reduced model better"));
  svg.append(s("text", { x: x(lim) - 4, y: H - 10, "text-anchor": "end" }, "full model better →"));
  return svg;
}

// One whole split into parts, at a glance: a tall segmented bar with the share printed inside each part that fits.
// parts: [{ label, value, kind }], where kind is a class that sets the fill and a readable text colour for each
// theme: "likely" (teal), "uncertain" (neutral) or "unlikely" (grey).
export function segmentBar(parts, { format = (v, total) => pct(v / total) } = {}) {
  const total = parts.reduce((t, p) => t + p.value, 0);
  const bar = h("div", { class: "seg-bar", role: "img", "aria-label": parts.map((p) => `${p.label}: ${format(p.value, total)}`).join(", ") },
    parts.filter((p) => p.value > 0).map((p) => h("div", { class: `seg ${p.kind}`, tabindex: 0, style: { flexGrow: p.value },
      "data-tip": `${p.label}\n${format(p.value, total)}` }, p.value / total >= 0.1 ? h("span", {}, format(p.value, total)) : null)));
  const legend = h("div", { class: "legend" }, parts.map((p) => h("span", {}, h("i", { class: `sw seg-key ${p.kind}` }), p.label)));
  return h("div", { class: "seg-wrap" }, bar, legend);
}

// Line chart with shared axes. series: [{ label, color, points: [[x, y]], width? }]. A legend is always shown for
// two or more series, and up to four lines are labelled at their right end.
export function lineChart(series, { height = 300, width = W, x: xo, y: yo, band = null } = {}) {
  const m = { top: 14, right: width < 560 ? 104 : 130, bottom: 44, left: 52 };
  const xs = series.flatMap((sr) => sr.points.map((p) => p[0]));
  const x = scale([xo?.min ?? Math.min(...xs), xo?.max ?? Math.max(...xs)], [m.left, width - m.right]);
  const y = scale([yo.min, yo.max], [height - m.bottom, m.top]);
  const fmt = yo.format ?? ((v) => v);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": yo.label });
  for (const t of yo.ticks) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end" }, fmt(t)));
  }
  for (const t of xo.ticks) svg.append(s("text", { x: x(t), y: height - m.bottom + 17, "text-anchor": "middle" }, t));
  svg.append(s("line", { class: "axis", x1: m.left, x2: width - m.right, y1: height - m.bottom, y2: height - m.bottom }));
  axisTitle(svg, (m.left + width - m.right) / 2, height - 6, xo.label);
  axisTitle(svg, 12, (m.top + height - m.bottom) / 2, yo.label, true);
  if (band) {
    for (const sr of series.filter((x2) => x2.band)) {
      const top = sr.band.map(([a, , hi]) => `${x(a)},${y(hi)}`);
      const bottom = [...sr.band].reverse().map(([a, lo]) => `${x(a)},${y(lo)}`);
      svg.append(s("polygon", { points: [...top, ...bottom].join(" "), fill: sr.color, opacity: 0.1 }));
    }
  }
  const ends = [];
  for (const sr of series) {
    svg.append(s("polyline", { points: sr.points.map(([a, b]) => `${x(a)},${y(b)}`).join(" "), fill: "none", stroke: sr.color,
      "stroke-width": sr.width ?? 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    for (const [a, b] of sr.points) {
      svg.append(s("circle", { cx: x(a), cy: y(b), r: 4, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2 }));
      svg.append(s("circle", { class: "mark", cx: x(a), cy: y(b), r: 12, fill: "transparent", tabindex: -1, "data-tip": `${sr.label}\n${xo.tip?.(a) ?? a}: ${fmt(b)}` }));
    }
    const [lx, ly] = sr.points.at(-1);
    ends.push({ y: y(ly), label: sr.label, x: x(lx) });
  }
  if (series.length <= 4) {
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
    for (const e of ends) svg.append(s("text", { class: "value-label", x: e.x + 10, y: e.y + 4 }, e.label));
  }
  const wrap = h("div", {}, svg);
  if (series.length > 1) wrap.append(h("div", { class: "legend", style: { marginTop: "4px" } }, series.map((sr) => h("span", { style: { "--c": sr.color } }, h("i", { class: "line" }), sr.label))));
  return wrap;
}

// Calibration: predicted chance (x) against the share who actually responded (y), with the ideal diagonal.
// series: [{ label, color, bins: [{ predicted, observed, n, ci }] }]
export function calibrationChart(series, { height = 330, width = W } = {}) {
  const m = { top: 14, right: 18, bottom: 46, left: 54 };
  const x = scale([0, 1], [m.left, width - m.right]);
  const y = scale([0, 1], [height - m.bottom, m.top]);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Predicted chance of responding against the share who responded" });
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end" }, pct(t)));
    svg.append(s("text", { x: x(t), y: height - m.bottom + 17, "text-anchor": "middle" }, pct(t)));
  }
  svg.append(s("line", { class: "axis", x1: x(0), y1: y(0), x2: x(1), y2: y(1) }));
  svg.append(s("text", { x: x(0.97), y: y(0.97) + 16, "text-anchor": "end" }, "perfectly honest"));
  axisTitle(svg, (m.left + width - m.right) / 2, height - 8, "Predicted chance of responding (patients grouped in fifths)");
  axisTitle(svg, 14, (m.top + height - m.bottom) / 2, "Share who actually responded", true);
  for (const sr of series) {
    svg.append(s("polyline", { points: sr.bins.map((b) => `${x(b.predicted)},${y(b.observed)}`).join(" "), fill: "none", stroke: sr.color, "stroke-width": 2, "stroke-linejoin": "round" }));
    for (const b of sr.bins) {
      svg.append(s("circle", { class: "mark", cx: x(b.predicted), cy: y(b.observed), r: 5.5, fill: sr.color, stroke: "var(--surface)", "stroke-width": 2, tabindex: 0,
        "data-tip": `${sr.label}\nPredicted ${pct(b.predicted)}, actually ${pct(b.observed)} (${b.n} patients)` }));
    }
  }
  return h("div", {}, svg, h("div", { class: "legend", style: { marginTop: "4px" } }, series.map((sr) => h("span", { style: { "--c": sr.color } }, h("i", { class: "line" }), sr.label))));
}

// Columns for counts (one series, so no legend): rounded tops, 2px gaps.
export function columnChart(bins, { height = 220, width = W, xLabel, yLabel, unit = "patients" } = {}) {
  const m = { top: 14, right: 12, bottom: 44, left: 44 };
  const maxN = Math.max(...bins.map((b) => b.n));
  const bw = (width - m.left - m.right) / bins.length;
  const y = scale([0, maxN], [height - m.bottom, m.top]);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": yLabel });
  for (const t of niceTicks(maxN)) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end" }, t));
  }
  bins.forEach((b, i) => {
    const w = Math.min(24, bw - 2);
    const x0 = m.left + i * bw + (bw - w) / 2;
    const top = y(b.n);
    const r = Math.min(4, w / 2, height - m.bottom - top);
    if (b.n > 0) {
      svg.append(s("path", {
        class: "mark", fill: b.color ?? "var(--reduced)", tabindex: 0, "data-tip": `${b.label} ${xLabel.toLowerCase()}: ${b.n} ${unit}`,
        d: `M${x0},${height - m.bottom} V${top + r} q0,-${r} ${r},-${r} h${w - 2 * r} q${r},0 ${r},${r} V${height - m.bottom} Z`,
      }));
    }
    if (bins.length <= 16 || i % 2 === 0) svg.append(s("text", { x: x0 + w / 2, y: height - m.bottom + 17, "text-anchor": "middle" }, b.label));
  });
  svg.append(s("line", { class: "axis", x1: m.left, x2: width - m.right, y1: height - m.bottom, y2: height - m.bottom }));
  axisTitle(svg, (m.left + width - m.right) / 2, height - 6, xLabel);
  return svg;
}

function niceTicks(max) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((st) => max / st <= 5) ?? 1000;
  const out = [];
  for (let v = 0; v <= max; v += step) out.push(v);
  return out;
}

// Audiogram: frequency left to right (log scale), hearing level top to bottom (worse = lower).
// series: [{ label, color, points: [{ frequency, value }], dashed? }]
export function audiogramChart(series, { freqs = [125, 250, 500, 1000, 2000, 4000, 8000], height = 230, maxDb = 120 } = {}) {
  const m = { top: 10, right: 12, bottom: 28, left: 38 };
  const x = scale([Math.log2(freqs[0] * 0.85), Math.log2(freqs.at(-1) * 1.15)], [m.left, W - m.right]);
  const fx = (f) => x(Math.log2(f));
  const y = scale([-10, maxDb], [m.top, height - m.bottom]);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": `Audiogram: ${series.map((sr) => sr.label).join(", ")}` });
  svg.append(s("rect", { class: "normal-zone", x: m.left, y: y(-10), width: W - m.left - m.right, height: y(20) - y(-10), rx: 6 }));
  for (let db = 0; db <= maxDb; db += 20) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: W - m.right, y1: y(db), y2: y(db) }));
    svg.append(s("text", { x: m.left - 8, y: y(db) + 4, "text-anchor": "end" }, db));
  }
  for (const f of freqs) {
    svg.append(s("line", { class: "grid", x1: fx(f), x2: fx(f), y1: m.top, y2: height - m.bottom }));
    svg.append(s("text", { x: fx(f), y: height - m.bottom + 17, "text-anchor": "middle" }, f >= 1000 ? `${f / 1000}k` : f));
  }
  for (const sr of series) {
    svg.append(s("polyline", { points: sr.points.map((p) => `${fx(p.frequency)},${y(Math.min(maxDb, p.value))}`).join(" "), fill: "none", stroke: sr.color,
      "stroke-width": 2, "stroke-dasharray": sr.dashed ? "6 5" : null, "stroke-linejoin": "round" }));
    for (const p of sr.points) {
      svg.append(s("circle", { class: "mark", cx: fx(p.frequency), cy: y(Math.min(maxDb, p.value)), r: 4.5, fill: sr.dashed ? "var(--surface)" : sr.color,
        stroke: sr.dashed ? sr.color : "var(--surface)", "stroke-width": 2, tabindex: 0, "data-tip": `${sr.label}, ${hz(p.frequency)}\n${Math.round(p.value)} dB HL` }));
    }
  }
  return h("div", {}, svg, h("div", { class: "legend", style: { marginTop: "4px" } },
    series.map((sr) => h("span", { style: { "--c": sr.color } }, h("i", { class: "line" }), sr.label)), h("span", {}, h("i", { class: "sw zone" }), "typical hearing")));
}

// Ring gauge (0-1), with a big number and a caption in the middle.
export function ringGauge(value, caption, text = pct(value)) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return s("svg", { class: "ring", viewBox: "0 0 100 100", role: "img", "aria-label": `${caption}: ${text}` },
    s("circle", { class: "track-c", cx: 50, cy: 50, r, fill: "none", "stroke-width": 7 }),
    s("circle", { class: "value-c", cx: 50, cy: 50, r, fill: "none", "stroke-width": 7, "stroke-linecap": "round",
      "stroke-dasharray": c, "stroke-dashoffset": c * (1 - Math.max(0, Math.min(1, value))), transform: "rotate(-90 50 50)" }),
    s("text", { class: "big", x: 50, y: 54, "text-anchor": "middle" }, text),
    s("text", { class: "cap", x: 50, y: 68, "text-anchor": "middle" }, caption));
}
