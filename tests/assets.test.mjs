import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../web/", import.meta.url));
const exists = (p) => existsSync(path.join(WEB, p.replace(/^\//, "").split(/[?#]/)[0]));
const pages = readdirSync(WEB).filter((f) => f.endsWith(".html") && !f.startsWith("google"));

test("every local src/href in every page resolves to a real file", () => {
  const missing = [];
  for (const f of pages) {
    const html = readFileSync(path.join(WEB, f), "utf8");
    for (const m of html.matchAll(/(?:src|href)="([^"#?][^"]*)"/g)) {
      const u = m[1];
      if (/^(https?:|mailto:|data:|tel:)/.test(u)) continue;
      const rel = u.startsWith("/") ? u : "/" + u;                       // pages live at the web root
      if (/^\/(read|read-encryptpass|read-pastebin)$/.test(rel)) continue; // clean URLs handled by redirects
      if (!exists(rel)) missing.push(`${f} → ${u}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("manifest icons exist and have the declared dimensions", () => {
  const m = JSON.parse(readFileSync(path.join(WEB, "site.webmanifest"), "utf8"));
  for (const i of m.icons) {
    assert.ok(exists(i.src), i.src);
    const buf = readFileSync(path.join(WEB, i.src.replace(/^\//, "")));
    const [w, h] = [buf.readUInt32BE(16), buf.readUInt32BE(20)];   // PNG IHDR
    assert.equal(`${w}x${h}`, i.sizes, i.src);
  }
});

test("service-worker precache list only names files that exist", () => {
  const sw = readFileSync(path.join(WEB, "sw.js"), "utf8");
  const shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, "]"));
  const missing = shell.filter((u) => u !== "/" && !exists(u));
  assert.deepEqual(missing, []);
});

test("every brand variant exists in dark and light; icons are small", () => {
  for (const f of ["mark", "logo", "icon", "icon-maskable"]) for (const t of ["dark", "light"]) assert.ok(exists(`assets/brand/${f}-${t}.svg`), `${f}-${t}.svg`);
  for (const f of ["icon-192", "icon-512", "icon-maskable-512", "apple-touch-icon", "favicon-16", "favicon-32", "og-image"]) {
    assert.ok(exists(`assets/img/${f}.png`) && exists(`assets/img/${f}-light.png`), f);
  }
  assert.ok(exists("favicon.svg") && exists("favicon.ico"));
  assert.ok(statSync(path.join(WEB, "assets/img/icon-192.png")).size < 30_000);
  assert.ok(statSync(path.join(WEB, "assets/img/og-image.png")).size < 400_000);
});

test("no leftover references to the old Supabase-era or removed assets", () => {
  for (const f of pages) assert.ok(!/alt="EncryptSecret Logo"/.test(readFileSync(path.join(WEB, f), "utf8")), f);
});

test("every page with a header has the same 5-link nav, with the right page marked active", () => {
  const expectActive = { "index.html": "index.html", "read.html": "index.html", "encryptpass.html": "encryptpass.html", "read-encryptpass.html": "encryptpass.html",
    "pastebin.html": "pastebin.html", "read-pastebin.html": "pastebin.html", "support.html": "support.html", "download.html": "download.html" };
  for (const f of pages) {
    const html = readFileSync(path.join(WEB, f), "utf8");
    const nav = html.match(/<nav class="site-nav"[^>]*>([\s\S]*?)<\/nav>/);
    if (!nav) { assert.ok(["404.html"].includes(f), `${f} has no primary nav`); continue; }
    const links = [...nav[1].matchAll(/<a href="([^"]+)" class="nav-link( active)?"/g)].map((m) => [m[1], Boolean(m[2])]);
    assert.deepEqual(links.map((l) => l[0]), ["index.html", "encryptpass.html", "pastebin.html", "download.html", "support.html"], f);
    assert.deepEqual(links.filter((l) => l[1]).map((l) => l[0]), expectActive[f] ? [expectActive[f]] : [], f);
  }
});
