import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKIP = new Set(["node_modules", "dist", ".git", "release", "android"]);
const TEXT = /\.(mjs|cjs|js|json|html|md|txt|toml|yml|yaml|py|xml)$|^Dockerfile$/;

function* files(dir) {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;

    const p = path.join(dir, n);
    const relativePath = path.relative(ROOT, p).split(path.sep).join("/");

    // Ignore generated desktop app files; they are not source files.
    if (relativePath === "desktop/app") continue;

    if (statSync(p).isDirectory()) {
      yield* files(p);
    } else if (TEXT.test(n)) {
      yield p;
    }
  }
}
// The single source of truth for the repository is REPO in web/assets/js/config.js.
const REPO = readFileSync(path.join(ROOT, "web/assets/js/config.js"), "utf8").match(/export const REPO = "([^"]+)"/)[1];
const OWNER = REPO.split("/")[0];

test("config.js REPO is owner/encryptsecret", () => assert.match(REPO, /^[A-Za-z0-9-]+\/encryptsecret$/));

test("every GitHub link/badge/--repo in the project points at the configured repository owner", () => {
  const bad = [];
  for (const f of files(ROOT)) {
    const s = readFileSync(f, "utf8");
    for (const m of s.matchAll(/(?:github\.com\/|--repo |github\/v\/release\/|repos\/)([A-Za-z0-9-]+)\/encryptsecret/g)) {
      if (m[1] !== OWNER) bad.push(`${path.relative(ROOT, f)}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("download buttons use the stable asset names the release workflow produces", () => {
  const dl = readFileSync(path.join(ROOT, "web/download.html"), "utf8");
  for (const asset of ["EncryptSecret-Setup.exe", "EncryptSecret.apk"]) {
    assert.ok(dl.includes(`https://github.com/${REPO}/releases/latest/download/${asset}`), asset);
    assert.ok(readFileSync(path.join(ROOT, ".github/workflows/release.yml"), "utf8").includes(asset), `release.yml must publish ${asset}`);
  }
});
