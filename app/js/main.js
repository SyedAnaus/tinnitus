import * as dashboard from "./pages/dashboard.js";
import * as interview from "./pages/interview.js";
import * as method from "./pages/method.js";
import * as patients from "./pages/patients.js";
import * as summary from "./pages/summary.js";
import { banner, enableThemeToggle, enableTooltips } from "./ui.js";

// Old links from the earlier version still land somewhere sensible.
const routes = { "": dashboard, interview, patients, method, summary, about: method, report: summary, types: dashboard, measure: dashboard, check: interview };
const WIDE = new Set([dashboard, interview, patients]);
const main = document.getElementById("main");
let cleanup = null;
let current = 0;

async function route() {
  const name = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  const page = routes[name] ?? dashboard;
  const visit = ++current;
  if (typeof cleanup === "function") cleanup();
  cleanup = null;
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
