import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncAll } from "../scripts/sync-partials.mjs";
import { CSP } from "../server/lib/security-headers.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url)), WEB = path.join(ROOT, "web");
const pages = readdirSync(WEB).filter((f) => f.endsWith(".html") && !f.startsWith("google") && f !== "404.html");
const read = (f) => readFileSync(path.join(WEB, f), "utf8");

test("shared header/footer/icon sprite are identical everywhere (run `node scripts/sync-partials.mjs`)", () => {
  assert.deepEqual(syncAll({ write: false }), []);
  for (const f of pages) for (const part of ["icons", "header", "footer"]) assert.ok(read(f).includes(`<!-- partial:${part} -->`), `${f} is missing the ${part} partial`);
});

test("no third-party hosts are loaded: CSS, fonts, scripts, images and the CSP are all same-origin", () => {
  assert.ok(!/https?:/.test(CSP), "CSP must not allow any external host");
  const offenders = [];
  for (const f of readdirSync(WEB).filter((x) => x.endsWith(".html"))) {
    for (const m of read(f).matchAll(/<(link|script|img|iframe|source|video|audio)\b[^>]*\b(?:src|href|srcset)="(https?:\/\/[^"]+)"/gi)) {
      const tag = m[0];
      if (m[1].toLowerCase() === "link" && /rel="(canonical|alternate|author|me|prev|next)"/i.test(tag)) continue; // metadata for crawlers: nothing is fetched
      offenders.push(`${f}: <${m[1]}> ${m[2]}`);
    }
  }
  for (const css of readdirSync(path.join(WEB, "assets/css"))) {
    for (const m of readFileSync(path.join(WEB, "assets/css", css), "utf8").matchAll(/(?:url\(|@import\s+)["']?(https?:\/\/[^"')\s]+)/g)) offenders.push(`${css}: ${m[1]}`);
  }
  assert.deepEqual(offenders, []);
});

test("every @font-face file exists on disk and is a WOFF", () => {
  const css = readFileSync(path.join(WEB, "assets/css/styles.css"), "utf8");
  const urls = [...css.matchAll(/url\("(\/assets\/fonts\/[^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 12);
  for (const u of urls) {
    const f = path.join(WEB, u); assert.ok(existsSync(f), u);
    assert.equal(readFileSync(f).subarray(0, 4).toString("latin1"), "wOFF", u);
  }
});

test("every icon referenced by a page or script exists in the sprite; Font Awesome is gone", () => {
  const icons = JSON.parse(readFileSync(path.join(ROOT, "src/partials/icons.json"), "utf8"));
  const used = new Set();
  const files = [...pages.map(read), ...readdirSync(path.join(WEB, "assets/js")).map((j) => readFileSync(path.join(WEB, "assets/js", j), "utf8"))];
  for (const src of files) {
    for (const m of src.matchAll(/#i-([a-z0-9-]+)/g)) used.add(m[1]);
    for (const m of src.matchAll(/icon\("([a-z0-9-]+)"/g)) used.add(m[1]);
    assert.ok(!/fa-solid|fa-brands|fontawesome/i.test(src));
  }
  assert.deepEqual([...used].filter((n) => !(n in icons)), []);
});

test("each page has exactly one <h1> and one hero; read pages use the compact hero", () => {
  for (const f of pages) {
    const html = read(f);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, `${f}: h1 count`);
    assert.equal((html.match(/<section class="hero\b/g) || []).length, 1, `${f}: hero count`);
    if (f.startsWith("read")) assert.match(html, /hero hero--compact/, `${f}: compact hero`);
  }
});

test("no inline styles/scripts anywhere (strict CSP)", () => {
  for (const f of readdirSync(WEB).filter((x) => x.endsWith(".html"))) {
    const html = read(f);
    assert.ok(!/\sstyle="/.test(html), `${f}: inline style attribute`);
    assert.ok(!/<style\b/.test(html), `${f}: <style> block`);
    assert.ok(!/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/.test(html), `${f}: inline script`);
    assert.ok(!/\son[a-z]+="/i.test(html), `${f}: inline event handler`);
  }
});

test("the mobile drawer is wired: button controls an inert-by-default drawer with a Close button", () => {
  for (const f of pages) {
    const html = read(f);
    assert.match(html, /id="menuToggle"[^>]*aria-expanded="false"[^>]*aria-controls="mobileMenu"/, f);
    assert.match(html, /<aside class="drawer" id="mobileMenu"[^>]* inert>/, f);
    assert.match(html, /id="menuClose"[^>]*aria-label="Close menu"/, f);
  }
});

test("every page preloads the two critical fonts and uses root-absolute asset paths", () => {
  for (const f of pages) {
    const html = read(f);
    assert.match(html, /rel="preload" href="\/assets\/fonts\/inter-400-latin\.woff" as="font" type="font\/woff" crossorigin/, `${f}: Inter 400 preload`);
    assert.match(html, /rel="preload" href="\/assets\/fonts\/inter-700-latin\.woff" as="font" type="font\/woff" crossorigin/, `${f}: Inter 700 preload`);
    assert.ok(!/(?:href|src)="assets\//.test(html), `${f}: relative asset path`);
  }
});
