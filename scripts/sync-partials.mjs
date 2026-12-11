// Stamps the shared partials (src/partials/*) into every page between marker comments:
//   <!-- partial:icons --> … <!-- /partial:icons -->   (inline SVG sprite)
//   <!-- partial:header --> … <!-- /partial:header --> (header + mobile drawer; active link is per page)
//   <!-- partial:footer --> … <!-- /partial:footer -->
// Pages stay plain static HTML (no build step at deploy time); a test fails if any page is out of sync.
//   node scripts/sync-partials.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "web"), PART = path.join(ROOT, "src", "partials");

export const NAV = [
  { href: "index.html", label: "EncryptNote", icon: "lock" },
  { href: "encryptpass.html", label: "EncryptPass", icon: "key" },
  { href: "pastebin.html", label: "Private PasteBin", icon: "code" },
  { href: "download.html", label: "Download", icon: "download" },
  { href: "support.html", label: "Support", icon: "help-circle" },
];
export const ACTIVE = { "index.html": "index.html", "read.html": "index.html", "encryptpass.html": "encryptpass.html",
  "read-encryptpass.html": "encryptpass.html", "pastebin.html": "pastebin.html", "read-pastebin.html": "pastebin.html",
  "support.html": "support.html", "download.html": "download.html" };

const partial = (name) => readFileSync(path.join(PART, `${name}.html`), "utf8").trimEnd();

/** The icon sprite is generated from src/partials/icons.json ({ name: "<inner svg>" }): add an icon there and re-run the sync. */
function iconSprite() {
  const icons = JSON.parse(readFileSync(path.join(PART, "icons.json"), "utf8"));
  const symbols = Object.entries(icons).map(([n, body]) => `<symbol id="i-${n}" viewBox="0 0 24 24">${body}</symbol>`).join("");
  return `<svg class="sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${symbols}</svg>`;
}

export function render(name, page) {
  if (name === "icons") return iconSprite();
  const t = partial(name);
  if (name !== "header") return t;
  const act = ACTIVE[page];
  const cur = (h) => (h === act ? ' aria-current="page"' : "");
  const nav = NAV.map((n) => `        <a href="${n.href}" class="nav-link${n.href === act ? " active" : ""}"${cur(n.href)}>${n.label}</a>`).join("\n");
  const drawer = NAV.map((n) => `        <a href="${n.href}" class="drawer-link${n.href === act ? " active" : ""}"${cur(n.href)}><svg class="icon" aria-hidden="true"><use href="#i-${n.icon}"/></svg><span>${n.label}</span></a>`).join("\n");
  return t.replace("{{NAV}}", () => nav).replace("{{DRAWER_NAV}}", () => drawer);
}

/** Returns the pages that were (or, with write:false, would be) changed. */
export function syncAll({ write = true } = {}) {
  const changed = [];
  for (const file of readdirSync(WEB).filter((f) => f.endsWith(".html"))) {
    const p = path.join(WEB, file);
    const before = readFileSync(p, "utf8").replace(/\r\n/g, "\n"); // CRLF checkouts (Windows) must not count as "out of sync"
    let after = before;
    for (const name of ["icons", "header", "footer"]) {
      const re = new RegExp(`(<!-- partial:${name} -->)[\\s\\S]*?(<!-- /partial:${name} -->)`);
      if (re.test(after)) after = after.replace(re, (_m, open, close) => `${open}\n    ${render(name, file)}\n    ${close}`);
    }
    if (after !== before) { changed.push(file); if (write) writeFileSync(p, after); }
  }
  return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const changed = syncAll();
  console.log(changed.length ? `updated: ${changed.join(", ")}` : "partials already in sync");
}
