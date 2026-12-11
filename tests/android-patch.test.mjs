import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../mobile/patch-android.mjs", import.meta.url));
function project({ gradle, manifest }) {
  const d = mkdtempSync(path.join(tmpdir(), "es-android-"));
  mkdirSync(path.join(d, "android/app/src/main"), { recursive: true });
  writeFileSync(path.join(d, "package.json"), JSON.stringify({ version: "3.0.0" }));
  writeFileSync(path.join(d, "android/app/build.gradle"), gradle);
  writeFileSync(path.join(d, "android/app/src/main/AndroidManifest.xml"), manifest);
  return d;
}
const run = (d, version) => spawnSync("node", [SCRIPT], { cwd: d, encoding: "utf8", env: { ...process.env, ...(version ? { VERSION: version } : {}) } });
const GRADLE = `android {\n    namespace = "com.onexportal.encryptsecret"\n    defaultConfig {\n        applicationId "com.onexportal.encryptsecret"\n        versionCode 1\n        versionName "1.0"\n    }\n}\n`;
const MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application android:allowBackup="true" android:icon="@mipmap/ic_launcher" android:label="@string/app_name">\n    </application>\n</manifest>\n`;
const read = (d, f) => readFileSync(path.join(d, f), "utf8");

test("patches a typical Capacitor template: version, backups off, cleartext off, FLAG_SECURE", () => {
  const d = project({ gradle: GRADLE, manifest: MANIFEST });
  const r = run(d, "4.2.7"); assert.equal(r.status, 0, r.stderr);
  assert.match(read(d, "android/app/build.gradle"), /versionCode 40207\b/); assert.match(read(d, "android/app/build.gradle"), /versionName "4\.2\.7"/);
  const mf = read(d, "android/app/src/main/AndroidManifest.xml");
  assert.match(mf, /android:allowBackup="false"/); assert.match(mf, /android:usesCleartextTraffic="false"/);
  assert.equal((mf.match(/usesCleartextTraffic/g) || []).length, 1, "attribute must not be duplicated (duplicate attributes break the manifest)");
  assert.match(read(d, "android/app/src/main/java/com/onexportal/encryptsecret/MainActivity.java"), /FLAG_SECURE/);
});

test("tolerates template variations: `versionCode = 1`, attributes already present, no allowBackup at all", () => {
  const d = project({ gradle: GRADLE.replace("versionCode 1", "versionCode = 1"),
    manifest: MANIFEST.replace('android:allowBackup="true" ', 'android:usesCleartextTraffic="true" ') });
  const r = run(d); assert.equal(r.status, 0, r.stderr);                       // no VERSION → falls back to package.json (3.0.0)
  assert.match(read(d, "android/app/build.gradle"), /versionCode 30000\b/);
  const mf = read(d, "android/app/src/main/AndroidManifest.xml");
  assert.match(mf, /usesCleartextTraffic="false"/); assert.match(mf, /allowBackup="false"/); assert.equal((mf.match(/usesCleartextTraffic/g) || []).length, 1);
});

test("is idempotent (running twice is fine) and fails loudly on a bad version or a missing project", () => {
  const d = project({ gradle: GRADLE, manifest: MANIFEST });
  assert.equal(run(d, "1.0.0").status, 0); assert.equal(run(d, "1.0.0").status, 0);
  assert.notEqual(run(d, "not-a-version").status, 0);
  assert.notEqual(spawnSync("node", [SCRIPT], { cwd: mkdtempSync(path.join(tmpdir(), "es-empty-")), encoding: "utf8" }).status, 0);
});
