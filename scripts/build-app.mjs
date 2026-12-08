// Builds the bundle used by the Windows (Electron) and Android (Capacitor) apps → dist/app
//   node scripts/build-app.mjs            (SITE_URL defaults to the production site)
//   SITE_URL=http://localhost:8899 node scripts/build-app.mjs   (testing against a local API)
//
// The apps ship the site's own files, so the page code is fixed at install time and signed with the
// app — the server can't swap in different JavaScript later. Only /api calls go over the network.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CSP } from "../server/lib/security-headers.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist", "app");
const SITE_URL = (process.env.SITE_URL || "https://encryptsecret.onexportalhq.com").replace(/\/$/, "");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const SKIP = new Set(["_headers", "sw.js", "robots.txt", "sitemap.xml", "llms.txt"]);
cpSync(path.join(root, "web"), out, {
  recursive: true,
  filter: (src) => !SKIP.has(path.basename(src)) && !path.basename(src).startsWith("google"),
});

// 1. point the bundled code at the hosted API; share links use the public site URL
const cfgPath = path.join(out, "assets/js/config.js");
let cfg = readFileSync(cfgPath, "utf8");
cfg = cfg.replace(/export const API_BASE = "[^"]*";/, `export const API_BASE = "${SITE_URL}";`)
         .replace(/export const SHARE_ORIGIN = "[^"]*";/, `export const SHARE_ORIGIN = "${SITE_URL}";`);
if (!cfg.includes(`API_BASE = "${SITE_URL}"`)) throw new Error("config.js rewrite failed");
writeFileSync(cfgPath, cfg);

// 2. app pages have no HTTP headers we control (file/custom scheme), so enforce the CSP via <meta>.
//    frame-ancestors / upgrade-insecure-requests are not valid or useful in a meta policy.
const appCsp = CSP.split("; ")
  .filter((d) => !d.startsWith("frame-ancestors") && !d.startsWith("upgrade-insecure-requests"))
  .map((d) => (d.startsWith("connect-src") ? `connect-src 'self' ${SITE_URL}` : d))
  .join("; ");
const meta = `<meta http-equiv="Content-Security-Policy" content="${appCsp}" />`;
let pages = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".html")) {
      const html = readFileSync(p, "utf8");
      if (!/<head[^>]*>/i.test(html)) throw new Error(`no <head> in ${name}`);
      writeFileSync(p, html.replace(/<head[^>]*>/i, (m) => `${m}\n  ${meta}`));
      pages++;
    }
  }
})(out);
console.log(`app bundle → ${path.relative(root, out)} (${pages} pages, API = ${SITE_URL})`);
