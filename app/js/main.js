import { stopAll } from "./audio/engine.js";
import * as about from "./pages/about.js";
import * as home from "./pages/home.js";
import * as interview from "./pages/interview.js";
import * as measure from "./pages/measure.js";
import * as summary from "./pages/report.js";
import * as types from "./pages/types.js";
import { banner, enableThemeToggle, enableTooltips } from "./ui.js";

// Old links (#/check, #/report) still work.
const routes = { "": home, interview, check: interview, measure, summary, report: summary, types, about };
const WIDE = new Set([home, interview, types]);
const main = document.getElementById("main");
let cleanup = null;
let current = 0;

async function route() {
  const name = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  const page = routes[name] ?? home;
  const visit = ++current;
  if (typeof cleanup === "function") cleanup();
  cleanup = null;
  stopAll();
  main.replaceChildren();
  main.classList.toggle("narrow", !WIDE.has(page));
  for (const a of document.querySelectorAll(".topbar nav a")) {
    const target = a.getAttribute("href").slice(2);
    if (routes[target] === page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
  try {
    const result = await page.render(main);
    if (visit === current) cleanup = result;
    else if (typeof result === "function") result();
  } catch (err) {
    console.error(err);
    main.append(banner("emergency", "Something went wrong on this page", String(err.message ?? err)));
  }
  main.focus({ preventScroll: true });
}

enableTooltips();
enableThemeToggle(document.getElementById("theme-toggle"));
window.addEventListener("hashchange", route);
route();
