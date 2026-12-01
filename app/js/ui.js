// Small DOM helpers shared by every page.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, children);
  return el;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v != null && v !== false) el.setAttribute(k, v);
  append(el, children);
  return el;
}

// Replace an element's contents. Unlike the built-in replaceChildren, null/false children are skipped
// (the built-in would show them as the text "null").
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

function setProps(el, props) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "style" && typeof v === "object") {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith("--")) el.style.setProperty(prop, val);
        else el.style[prop] = val;
      }
    } else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const ICONS = {
  alert: "M12 3 2 21h20L12 3zm0 6v5m0 3.5v.5",
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 9v6m0-10v.5",
  check: "M4 12.5 9.5 18 20 6",
  play: "M7 4v16l13-8z",
  stop: "M6 6h12v12H6z",
  ear: "M8 9a4 4 0 1 1 8 0c0 3-3 4-3 7a3 3 0 0 1-6 0M12 9v2",
  flask: "M9 3h6M10 3v6L4 20h16l-6-11V3",
  arrow: "M7 17 17 7M8 7h9v9",
  send: "M5 12h13M13 6l6 6-6 6",
  sun: "M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
  undo: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  restart: "M4 4v6h6M20 12a8 8 0 1 1-2.3-5.7L20 9",
  replay: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m3 1 5 3-5 3z",
  spark: "M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M18 6l-2.5 2.5m-7 7L6 18",
  wave: "M3 12h2m3-5v10m4-13v16m4-11v6m4-3h1",
  flag: "M5 21V4m0 0h11l-2 4 2 4H5",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0",
  printer: "M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z",
  trash: "M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13",
  skip: "M5 5l9 7-9 7zM18 5v14",
  chart: "M4 20V10m6 10V4m6 16v-7m4 7H3",
};

export function icon(name) {
  return s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    s("path", { d: ICONS[name] }));
}

const BANNER_ICON = { emergency: "alert", urgent: "alert", two_weeks: "alert", refer: "flag", consider: "flag", soon: "alert", info: "info", good: "check" };

// A status message. The level is always shown as words and an icon, never colour alone.
export function banner(level, title, body, ref) {
  return h("div", { class: `banner ${level}`, role: level === "emergency" ? "alert" : null },
    icon(BANNER_ICON[level] ?? "info"),
    h("div", {}, h("strong", {}, title), body ? h("p", {}, body) : null, ref ? h("div", { class: "ref" }, ref) : null));
}

export function chip(text, kind = "") {
  return h("span", { class: `chip ${kind}` }, kind === "done" ? icon("check") : null, text);
}

// Small uppercase label with a coloured square, as on the dashboard tiles.
export function label(text, square = "signal") {
  return h("div", { class: "label" }, square ? h("i", { class: `sq ${square === "signal" ? "" : square}` }) : null, text);
}

let groupId = 0;

// Radio buttons styled as pills. options: [{ id, label }]. Calls onChange(id).
export function choiceGroup({ legend, options, value, onChange }) {
  const name = `choice-${++groupId}`;
  return h("fieldset", { class: "question" },
    legend ? h("legend", {}, legend) : null,
    h("div", { class: "choices" }, options.map((o) =>
      h("label", { class: "choice" },
        h("input", { type: "radio", name, value: o.id, checked: o.id === value, onchange: () => onChange(o.id) }),
        h("span", {}, o.label)))));
}

export function tabs(items, active, onSelect) {
  return h("div", { class: "tabs", role: "tablist" }, items.map((t) =>
    h("button", { role: "tab", "aria-selected": String(t.id === active), onclick: () => onSelect(t.id) }, t.label)));
}

export function progressBar(fraction) {
  return h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(fraction * 100) },
    h("div", { style: { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` } }));
}

export const pct = (p, digits = 0) => `${(p * 100).toFixed(digits)}%`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const auc = (v) => v.toFixed(2);
// Coordinate width for charts that need to stay readable on a phone.
export const chartWidth = () => (window.innerWidth < 560 ? 360 : 640);
// A signed number with a true minus sign: +0.07, −0.01.
export const signed = (v, digits = 2) => {
  const text = Math.abs(v).toFixed(digits);
  return Number(text) === 0 ? text : `${v < 0 ? "−" : "+"}${text}`;
};

export function hz(f) {
  return f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 1 : 2).replace(/\.?0+$/, "")} kHz` : `${Math.round(f)} Hz`;
}

// Hover/focus tooltips for chart marks: any element with a data-tip attribute.
export function enableTooltips() {
  const tip = document.getElementById("tooltip");
  const show = (e) => {
    const target = e.target.closest?.("[data-tip]");
    if (!target) return;
    tip.textContent = target.getAttribute("data-tip");
    tip.hidden = false;
    const r = target.getBoundingClientRect();
    const x = e.clientX ?? r.left + r.width / 2;
    const y = e.clientY ?? r.top;
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, x + 12))}px`;
    tip.style.top = `${Math.max(8, y - tip.offsetHeight - 10)}px`;
  };
  const hide = (e) => {
    if (e.target.closest?.("[data-tip]")) tip.hidden = true;
  };
  document.addEventListener("mouseover", show);
  document.addEventListener("mousemove", show);
  document.addEventListener("mouseout", hide);
  document.addEventListener("focusin", show);
  document.addEventListener("focusout", hide);
}

const THEME_KEY = "nova-t-theme";

export function enableThemeToggle(button) {
  const paint = () => {
    const dark = document.documentElement.dataset.theme !== "light";
    fill(button, icon(dark ? "sun" : "moon"));
    button.setAttribute("aria-label", dark ? "Switch to the light theme" : "Switch to the dark theme");
  };
  button.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage blocked: the theme still changes for this visit.
    }
    paint();
  });
  paint();
}
