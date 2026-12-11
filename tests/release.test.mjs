import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
