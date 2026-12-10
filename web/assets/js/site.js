// Loaded by every page: theme toggle, mobile menu, footer year, PWA (website only).
import { initThemeToggle } from "./toggle.js";
import { initMenu } from "./menu.js";
import { initPwa } from "./pwa.js";
import { API_BASE } from "./config.js";

initThemeToggle();
initMenu();
const year = document.getElementById("year");
if (year) year.textContent = String(new Date().getFullYear());
if (!API_BASE) initPwa(); // app bundles (API_BASE set) must not register a service worker
