import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readVersions, versionProblems } from "../scripts/release.mjs";

test("package.json, desktop, mobile and the service worker all carry the same version, and CHANGELOG has a section for it", () => {
  assert.deepEqual(versionProblems(), [], JSON.stringify(readVersions()));
});

test("versionProblems catches the mistakes that bit us (mismatch, bad format, missing changelog)", () => {
  const ok = { "package.json": "3.0.0", "desktop/package.json": "3.0.0", "mobile/package.json": "3.0.0", "web/sw.js (VERSION)": "3.0.0" };
  assert.deepEqual(versionProblems(ok, "## 3.0.0 — x"), []);
  assert.match(versionProblems({ ...ok, "mobile/package.json": "2.1.0" }, "## 3.0.0")[0], /disagree/);
  assert.match(versionProblems({ ...ok, "web/sw.js (VERSION)": undefined }, "## 3.0.0")[0], /disagree/);
  assert.ok(versionProblems(ok, "## 2.9.9").some((p) => /CHANGELOG/.test(p)));
  assert.ok(versionProblems({ ...Object.fromEntries(Object.keys(ok).map((k) => [k, "3.0"])) }, "## 3.0").some((p) => /MAJOR\.MINOR\.PATCH/.test(p)));
});

test("release workflow: tag check explains itself, optional secrets are tolerated, attestation can't block a release", () => {
  const y = readFileSync(fileURLToPath(new URL("../.github/workflows/release.yml", import.meta.url)), "utf8");
  assert.match(y, /::error title=Tag does not match package\.json/);
  assert.match(y, /No WIN_CSC_LINK secret: building an UNSIGNED installer/);
  assert.match(y, /continue-on-error: true\s*\n\s*uses: actions\/attest-build-provenance@v2/);
  assert.match(y, /keytool -list/, "keystore is validated before the long Gradle build");
});

// ───────────── bump / lockfile drift ─────────────
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { bumpVersion, readVersions as readV, versionProblems as problems } from "../scripts/release.mjs";

/** A miniature project with the same shape as the real one (incl. characters that naive JSON rewriting would reformat). */
function fixture({ version = "3.0.1", lockVersion = version, changelog, crlf = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "es-release-"));
  const w = (f, t) => { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), t); };
  const pkg = (name) => `{\n  "name": "${name}",\n  "version": "${version}",\n  "scripts": { "test": "node --test \\"tests/**/*.test.mjs\\"" },\n  "build": { "copyright": "Copyright \\u00a9 2026" },\n  "dependencies": { "x": "^1.0.0" }\n}\n`;
  const lock = (name) => JSON.stringify({ name, version: lockVersion, lockfileVersion: 3, requires: true, packages: { "": { name, version: lockVersion, dependencies: { x: "^1.0.0" } }, "node_modules/x": { version: "1.2.3", resolved: "https://registry.npmjs.org/x/-/x-1.2.3.tgz" } } }, null, 2) + "\n";
  w("package.json", pkg("root")); w("desktop/package.json", pkg("desktop")); w("mobile/package.json", pkg("mobile"));
  w("package-lock.json", lock("root")); w("desktop/package-lock.json", lock("desktop")); w("mobile/package-lock.json", lock("mobile"));
  w("web/sw.js", `const VERSION = "${version}";\nself.addEventListener("install", () => {});\n`);
  let cl = changelog ?? `# Changelog\n\n## ${version} — 2026-01-01\n### Changed\n- Something real.\n\n## 3.0.0\n- Older.\n`;
  if (crlf) cl = cl.replace(/\n/g, "\r\n");
  w("CHANGELOG.md", cl);
  return root;
}
const text = (root, f) => readFileSync(path.join(root, f), "utf8");

test("readVersions sees the version recorded inside every lockfile (twice each) and flags drift with the fix", () => {
  const ok = fixture(); assert.deepEqual(problems(readV(ok), text(ok, "CHANGELOG.md")), []);
  assert.equal(Object.keys(readV(ok)).length, 10);
  const drift = fixture({ lockVersion: "3.0.0" });
  const p = problems(readV(drift), text(drift, "CHANGELOG.md"));
  assert.equal(p.length, 1); assert.match(p[0], /package-lock\.json=3\.0\.0/); assert.match(p[0], /bump 3\.0\.1/);
});

test("lockfiles are optional: a project without them still validates", () => {
  const root = fixture(); for (const f of ["package-lock.json", "desktop/package-lock.json", "mobile/package-lock.json"]) rmSync(path.join(root, f));
  assert.deepEqual(problems(readV(root), text(root, "CHANGELOG.md")), []);
});

test("bump changes ONLY the version strings (no reformatting) and writes a dated changelog stub", () => {
  const root = fixture(), before = Object.fromEntries(["package.json", "desktop/package.json", "mobile/package.json", "package-lock.json", "desktop/package-lock.json", "mobile/package-lock.json", "web/sw.js"].map((f) => [f, text(root, f)]));
  const touched = bumpVersion(root, "3.1.0", "2026-12-20");
  assert.deepEqual(touched.sort(), [...Object.keys(before), "CHANGELOG.md"].sort());
  for (const [f, was] of Object.entries(before)) {
    // swapping the new version back for the old one must reproduce the original file byte for byte: nothing else moved
    assert.equal(text(root, f).replace(/3\.1\.0/g, "3.0.1"), was, `${f}: only the version may differ`);
    const n = (was.match(/"version": "3\.0\.1"/g) || []).length;
    if (f.endsWith("package-lock.json")) assert.equal(n, 2, `${f}: top-level + root package`); else if (f.endsWith("package.json")) assert.equal(n, 1);
  }
  assert.match(text(root, "package.json"), /\\u00a9/, "escaped characters must survive untouched");
  assert.match(text(root, "package-lock.json"), /"version": "1\.2\.3"/, "dependency versions must not be touched");
  assert.match(text(root, "CHANGELOG.md"), /^# Changelog\n\n## 3\.1\.0 — 2026-12-20\n### Changed\n- TODO: describe/);
  assert.ok(text(root, "CHANGELOG.md").includes("## 3.0.1 — 2026-01-01"), "older entries stay intact");
  // versions now agree, but the release is NOT ready until the TODO is replaced
  const p = problems(readV(root), text(root, "CHANGELOG.md")); assert.equal(p.length, 1); assert.match(p[0], /TODO placeholder/);
  writeFileSync(path.join(root, "CHANGELOG.md"), text(root, "CHANGELOG.md").replace("TODO: describe what changed in this release.", "Added a thing."));
  assert.deepEqual(problems(readV(root), text(root, "CHANGELOG.md")), []);
});

test("bump to the current version repairs drifted lockfiles and nothing else (sync), and is idempotent", () => {
  const root = fixture({ lockVersion: "3.0.0" });
  assert.deepEqual(bumpVersion(root, "3.0.1").sort(), ["desktop/package-lock.json", "mobile/package-lock.json", "package-lock.json"]);
  assert.deepEqual(problems(readV(root), text(root, "CHANGELOG.md")), []);
  assert.deepEqual(bumpVersion(root, "3.0.1"), [], "second run changes nothing");
});

test("bump keeps CRLF changelogs consistent and inserts under the heading even without a blank line", () => {
  const crlf = fixture({ crlf: true }); bumpVersion(crlf, "3.0.2", "2026-12-20");
  const c = text(crlf, "CHANGELOG.md"); assert.ok(!/(?<!\r)\n/.test(c), "no bare LF in a CRLF file"); assert.match(c, /## 3\.0\.2 — 2026-12-20\r\n### Changed\r\n- TODO/);
  const tight = fixture({ changelog: "# Changelog\n## 3.0.1 — x\n- ok\n" }); bumpVersion(tight, "3.0.2", "2026-12-20");
  assert.match(text(tight, "CHANGELOG.md"), /^# Changelog\n\n## 3\.0\.2 — 2026-12-20\n/);
});

const ALL = ["package.json", "desktop/package.json", "mobile/package.json", "package-lock.json", "desktop/package-lock.json", "mobile/package-lock.json", "web/sw.js", "CHANGELOG.md"];
test("bump is all-or-nothing: a malformed LOCKFILE leaves every other file untouched", () => {
  const root = fixture();
  writeFileSync(path.join(root, "mobile/package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {} } }, null, 2) + "\n"); // no version fields
  const before = ALL.map((f) => text(root, f));
  assert.throws(() => bumpVersion(root, "3.0.2"), /mobile\/package-lock\.json: unexpected layout/);
  assert.deepEqual(ALL.map((f) => text(root, f)), before, "no file may have been written");
});
test("bump is all-or-nothing: a service worker without exactly one VERSION leaves every other file untouched", () => {
  const root = fixture();
  writeFileSync(path.join(root, "web/sw.js"), 'const VERSION = "3.0.1";\nconst VERSION = "3.0.1";\n'); // two matches
  const before = ALL.map((f) => text(root, f));
  assert.throws(() => bumpVersion(root, "3.0.2"), /web\/sw\.js: expected exactly one/);
  assert.deepEqual(ALL.map((f) => text(root, f)), before, "package.json and the lockfiles were validated earlier in the plan but must not have been written");
});

test("bump refuses bad versions and going backwards, and changes nothing", () => {
  const root = fixture({ version: "3.0.5" }), pkg = text(root, "package.json");
  for (const bad of ["3.0", "v3.0.6", "3.0.6-beta", "", "abc"]) assert.throws(() => bumpVersion(root, bad), /MAJOR\.MINOR\.PATCH/, bad);
  assert.throws(() => bumpVersion(root, "3.0.4"), /older than/); assert.throws(() => bumpVersion(root, "2.9.9"), /older than/);
  assert.equal(text(root, "package.json"), pkg);
  assert.doesNotThrow(() => bumpVersion(root, "3.0.5")); assert.doesNotThrow(() => bumpVersion(root, "10.0.0"));
});

test("the CLI works end to end: bump, then a changelog edit makes the project release-ready", () => {
  const root = fixture(); mkdirSync(path.join(root, "scripts"), { recursive: true });
  writeFileSync(path.join(root, "scripts/release.mjs"), readFileSync(fileURLToPath(new URL("../scripts/release.mjs", import.meta.url))));
  const run = (...a) => spawnSync("node", ["scripts/release.mjs", ...a], { cwd: root, encoding: "utf8" });
  const r = run("bump", "3.0.2"); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Version 3\.0\.2 set in/); assert.match(r.stdout, /replace the TODO/);
  assert.equal(run("bump").status, 2); assert.equal(run("bump", "nonsense").status, 1);
  assert.match(run("check").stderr + run("check").stdout, /TODO placeholder/);
});
