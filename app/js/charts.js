// SVG and HTML charts. Colours are CSS variables, so every chart follows the light/dark theme.
// Marks carry data-tip text, which ui.enableTooltips() shows on hover or keyboard focus.

import { h, hz, pct, s, typeColor } from "./ui.js";

const W = 640;
let uid = 0;

function scaleLinear([d0, d1], [r0, r1]) {
  return (v) => r0 + ((v - d0) * (r1 - r0)) / (d1 - d0);
}

const FREQS = [500, 1000, 2000, 3000, 4000, 6000, 8000];

// Audiogram: frequency left to right (log scale), hearing level top to bottom (worse = lower).
// series: [{ label, color, points: [{ frequency, mean, lo?, hi? }], kind: "measured" | "predicted", tip? }]
export function audiogramChart(series, { height = 320, maxDb = 90, compact = false } = {}) {
  const m = compact ? { top: 10, right: 12, bottom: 26, left: 34 } : { top: 16, right: 18, bottom: 44, left: 48 };
  const x = scaleLinear([Math.log2(420), Math.log2(9500)], [m.left, W - m.right]);
  const fx = (f) => x(Math.log2(f));
  const y = scaleLinear([-10, maxDb], [m.top, height - m.bottom]);
  const clamp = (v) => Math.min(maxDb, Math.max(-10, v));
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": `Audiogram: ${series.map((x) => x.label).join(", ")}` });
  svg.append(s("rect", { class: "normal-zone", x: m.left, y: y(-10), width: W - m.left - m.right, height: y(20) - y(-10), rx: 6 }));
  if (!compact) svg.append(s("text", { x: W - m.right - 8, y: y(20) - 7, "text-anchor": "end" }, "typical hearing"));
  for (let db = 0; db <= maxDb; db += 20) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: W - m.right, y1: y(db), y2: y(db) }));
    svg.append(s("text", { x: m.left - 8, y: y(db) + 4, "text-anchor": "end" }, db));
  }
  for (const f of FREQS) {
    svg.append(s("line", { class: "grid", x1: fx(f), x2: fx(f), y1: m.top, y2: height - m.bottom }));
    svg.append(s("text", { x: fx(f), y: height - m.bottom + 17, "text-anchor": "middle" }, f >= 1000 ? `${f / 1000}k` : f));
  }
  if (!compact) {
    svg.append(s("text", { x: (m.left + W - m.right) / 2, y: height - 6, "text-anchor": "middle" }, "Frequency (Hz)"));
    const cy = (m.top + height - m.bottom) / 2;
    svg.append(s("text", { x: 12, y: cy, "text-anchor": "middle", transform: `rotate(-90 12 ${cy})` }, "Hearing level (dB HL)"));
  }
  for (const sr of series) {
    const pts = sr.points;
    if (pts[0].lo != null) {
      const band = [...pts.map((p) => `${fx(p.frequency)},${y(clamp(p.lo))}`), ...[...pts].reverse().map((p) => `${fx(p.frequency)},${y(clamp(p.hi))}`)].join(" ");
      svg.append(s("polygon", { points: band, fill: sr.color, opacity: sr.kind === "predicted" ? 0.16 : 0.12 }));
    }
    svg.append(s("polyline", {
      points: pts.map((p) => `${fx(p.frequency)},${y(clamp(p.mean))}`).join(" "), fill: "none", stroke: sr.color, "stroke-width": 2,
      "stroke-dasharray": sr.kind === "predicted" ? "6 5" : null, "stroke-linejoin": "round", "stroke-linecap": "round",
    }));
    if (sr.kind !== "predicted" || !compact) {
      for (const p of pts) {
        const tip = `${sr.label}, ${hz(p.frequency)}\n${Math.round(p.mean)} dB HL${p.lo != null ? ` (range ${Math.round(p.lo)} to ${Math.round(p.hi)})` : ""}`;
        svg.append(s("circle", { class: "mark", cx: fx(p.frequency), cy: y(clamp(p.mean)), r: sr.kind === "predicted" ? 4 : 5.5,
          fill: sr.kind === "predicted" ? "var(--surface)" : sr.color, stroke: sr.kind === "predicted" ? sr.color : "var(--surface)", "stroke-width": 2, tabindex: 0, "data-tip": tip }));
      }
    }
  }
  const wrap = h("div", {}, svg);
  if (series.length > 1 || series[0]?.kind === "predicted") {
    wrap.append(h("div", { class: "legend", style: { marginTop: "6px" } }, series.map((sr) =>
      h("span", { style: { "--c": sr.color } }, h("i", { class: sr.kind === "predicted" ? "band" : "line" }), sr.label))));
  }
  return wrap;
}

// Predicted audiogram points from types.predictedAudiogram (mean and sd) as an 80% range.
export const predictedPoints = (pred) => pred.map((p) => ({ frequency: p.frequency, mean: p.mean, lo: p.mean - 1.28 * p.sd, hi: p.mean + 1.28 * p.sd }));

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

// One row per type: colour swatch + name, probability bar on a hatched track, value.
export function typeBars(types, probabilities, { highlight = null } = {}) {
  const lead = highlight ?? probabilities.indexOf(Math.max(...probabilities));
  return h("div", { class: "type-bars" }, types.map((t, k) =>
    h("div", { class: `type-bar${k === lead ? " lead" : ""}`, style: { "--c": typeColor(t) }, "data-tip": `${t.name}\n${pct(probabilities[k], 1)} likely`, tabindex: 0 },
      h("div", { class: "name" }, h("i", { class: "dot" }), h("span", {}, t.name)),
      h("div", { class: "val" }, pct(probabilities[k])),
      h("div", { class: "track hatched" }, h("i", { style: { width: `${Math.max(1.5, probabilities[k] * 100)}%` } })))));
}

// Line chart with shared axes. series: [{ label, color, points: [[x, y]], width? }]. A legend is always shown for
// two or more series, and up to four lines are labelled at their right end.
export function lineChart(series, { height = 300, x: xo, y: yo, ceiling = null, marker = null } = {}) {
  const m = { top: 14, right: 150, bottom: 44, left: 52 };
  const xs = series.flatMap((sr) => sr.points.map((p) => p[0]));
  const x = scaleLinear([xo?.min ?? Math.min(...xs), xo?.max ?? Math.max(...xs)], [m.left, W - m.right]);
  const y = scaleLinear([yo.min, yo.max], [height - m.bottom, m.top]);
  const fmt = yo.format ?? ((v) => v);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": yo.label });
  for (const t of yo.ticks) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: W - m.right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end" }, fmt(t)));
  }
  for (const t of xo.ticks) svg.append(s("text", { x: x(t), y: height - m.bottom + 17, "text-anchor": "middle" }, t));
  svg.append(s("line", { class: "axis", x1: m.left, x2: W - m.right, y1: height - m.bottom, y2: height - m.bottom }));
  svg.append(s("text", { x: (m.left + W - m.right) / 2, y: height - 6, "text-anchor": "middle" }, xo.label));
  const cy = (m.top + height - m.bottom) / 2;
  svg.append(s("text", { x: 12, y: cy, "text-anchor": "middle", transform: `rotate(-90 12 ${cy})` }, yo.label));
  if (ceiling != null) {
    svg.append(s("line", { x1: m.left, x2: W - m.right, y1: y(ceiling.value), y2: y(ceiling.value), stroke: "var(--muted)", "stroke-dasharray": "3 4" }));
    svg.append(s("text", { x: m.left + 6, y: y(ceiling.value) - 6 }, ceiling.label));
  }
  const ends = [];
  for (const sr of series) {
    svg.append(s("polyline", { points: sr.points.map(([a, b]) => `${x(a)},${y(b)}`).join(" "), fill: "none", stroke: sr.color,
      "stroke-width": sr.width ?? 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    for (const [a, b] of sr.points) {
      svg.append(s("circle", { class: "mark", cx: x(a), cy: y(b), r: 9, fill: "transparent", tabindex: -1, "data-tip": `${sr.label}\n${xo.tip?.(a) ?? a}: ${fmt(b)}` }));
    }
    const [lx, ly] = sr.points.at(-1);
    ends.push({ y: y(ly), label: sr.label, color: sr.color, x: x(lx) });
  }
  if (marker) {
    svg.append(s("circle", { cx: x(marker.x), cy: y(marker.y), r: 6, fill: "var(--signal)", stroke: "var(--surface)", "stroke-width": 2 }));
    svg.append(s("text", { x: x(marker.x) + 10, y: y(marker.y) + 18, style: "fill: var(--ink)" }, marker.label));
  }
  // Direct labels at the right end, nudged apart so they never overlap.
  if (series.length <= 4) {
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
    for (const e of ends) svg.append(s("text", { x: e.x + 8, y: e.y + 4, style: `fill: ${e.color}` }, e.label));
  }
  const wrap = h("div", {}, svg);
  if (series.length > 1) wrap.append(h("div", { class: "legend", style: { marginTop: "4px" } }, series.map((sr) => h("span", { style: { "--c": sr.color } }, h("i", { class: "line" }), sr.label))));
  return wrap;
}

// Reliability: the app's confidence (x) against how often it was right (y), with the ideal diagonal.
export function reliabilityChart(rows, { height = 300 } = {}) {
  const m = { top: 14, right: 20, bottom: 44, left: 52 };
  const x = scaleLinear([0.3, 1], [m.left, W - m.right]);
  const y = scaleLinear([0.3, 1], [height - m.bottom, m.top]);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": "Confidence against accuracy" });
  for (const t of [0.3, 0.5, 0.7, 0.9, 1]) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: W - m.right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end" }, pct(t)));
    svg.append(s("text", { x: x(t), y: height - m.bottom + 17, "text-anchor": "middle" }, pct(t)));
  }
  svg.append(s("line", { x1: x(0.3), y1: y(0.3), x2: x(1), y2: y(1), stroke: "var(--line-strong)", "stroke-dasharray": "4 4" }));
  svg.append(s("text", { x: x(0.93), y: y(0.98), "text-anchor": "end" }, "perfectly honest"));
  svg.append(s("text", { x: (m.left + W - m.right) / 2, y: height - 6, "text-anchor": "middle" }, "How sure the app was about the type"));
  const cy = (m.top + height - m.bottom) / 2;
  svg.append(s("text", { x: 12, y: cy, "text-anchor": "middle", transform: `rotate(-90 12 ${cy})` }, "How often it was right"));
  for (const r of rows) {
    svg.append(s("line", { x1: x(r.confidence), x2: x(r.confidence), y1: y(Math.max(0.3, r.ci[0])), y2: y(r.ci[1]), stroke: "var(--slate-ink)", "stroke-width": 2, "stroke-linecap": "round" }));
    svg.append(s("circle", { class: "mark", cx: x(r.confidence), cy: y(r.agreement), r: 4 + Math.sqrt(r.n) / 3.2, fill: "var(--slate-ink)", stroke: "var(--surface)", "stroke-width": 2, tabindex: 0,
      "data-tip": `Confidence ${pct(r.lo)}-${pct(r.hi)}: ${r.n} people\nAverage confidence ${pct(r.confidence)}\nRight ${pct(r.agreement)} of the time` }));
  }
  return svg;
}

// Columns for counts (one series, so no legend): rounded tops, 2px gaps.
export function columnChart(bins, { height = 220, xLabel, yLabel, highlight = null } = {}) {
  const m = { top: 14, right: 12, bottom: 44, left: 44 };
  const maxN = Math.max(...bins.map((b) => b.n));
  const bw = (W - m.left - m.right) / bins.length;
  const y = scaleLinear([0, maxN], [height - m.bottom, m.top]);
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": yLabel });
  for (const t of niceTicks(maxN)) {
    svg.append(s("line", { class: "grid", x1: m.left, x2: W - m.right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end" }, t));
  }
  bins.forEach((b, i) => {
    const x0 = m.left + i * bw + 1;
    const w = bw - 2;
    const top = y(b.n);
    const r = Math.min(4, w / 2, height - m.bottom - top);
    svg.append(s("path", {
      class: "mark", fill: b.label === highlight ? "var(--signal)" : "var(--slate-ink)", tabindex: 0, "data-tip": `${b.label} ${xLabel.toLowerCase()}: ${b.n} people`,
      d: `M${x0},${height - m.bottom} V${top + r} q0,-${r} ${r},-${r} h${w - 2 * r} q${r},0 ${r},${r} V${height - m.bottom} Z`,
    }));
    svg.append(s("text", { x: x0 + w / 2, y: height - m.bottom + 17, "text-anchor": "middle" }, b.label));
  });
  svg.append(s("line", { class: "axis", x1: m.left, x2: W - m.right, y1: height - m.bottom, y2: height - m.bottom }));
  svg.append(s("text", { x: (m.left + W - m.right) / 2, y: height - 6, "text-anchor": "middle" }, xLabel));
  return svg;
}

function niceTicks(max) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((st) => max / st <= 5) ?? 1000;
  const out = [];
  for (let v = 0; v <= max; v += step) out.push(v);
  return out;
}

// Small hatched-track bar with a value (0-1).
export function meter(value, color = "var(--slate-ink)") {
  return h("div", { class: "track hatched" }, h("i", { style: { width: `${Math.max(1, value * 100)}%`, "--c": color } }));
}

export const nextId = () => `c${++uid}`;
