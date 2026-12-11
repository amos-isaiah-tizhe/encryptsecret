// Run after `npx cap add android`. Hardens the generated project and stamps the version.
//   VERSION=2.0.0 node patch-android.mjs
// Tolerant of template differences (attribute present/absent, `versionCode 1` vs `versionCode = 1`),
// and fails loudly only if the END STATE is wrong, so a Capacitor update can't silently ship an insecure APK.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const ver = process.env.VERSION || JSON.parse(readFileSync("package.json", "utf8")).version;
const m = ver.match(/^(\d+)\.(\d+)\.(\d+)/);
if (!m) throw new Error(`bad VERSION "${ver}"`);
const versionCode = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
const app = "android/app";

function patch(file, fn, verify, what) {
  const before = readFileSync(file, "utf8"), after = fn(before);
  if (after !== before) writeFileSync(file, after);
  if (!verify(after)) throw new Error(`${what}: expected end state not reached in ${file}`);
}
const setAttr = (xml, name, value) =>
  new RegExp(`${name}="[^"]*"`).test(xml) ? xml.replace(new RegExp(`${name}="[^"]*"`), `${name}="${value}"`)
                                          : xml.replace(/<application/, `<application ${name}="${value}"`);

// 1. no cloud/device backups of app data; no cleartext traffic
patch(`${app}/src/main/AndroidManifest.xml`,
  (s) => setAttr(setAttr(s, "android:allowBackup", "false"), "android:usesCleartextTraffic", "false"),
  (s) => s.includes('android:allowBackup="false"') && s.includes('android:usesCleartextTraffic="false"'), "manifest hardening");

// 2. FLAG_SECURE: blocks screenshots, screen recording and the recent-apps thumbnail
const dir = path.join(app, "src/main/java/com/onexportal/encryptsecret");
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, "MainActivity.java"), `package com.onexportal.encryptsecret;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    super.onCreate(savedInstanceState);
  }
}
`);

// 3. version
const gradle = ["build.gradle", "build.gradle.kts"].map((f) => `${app}/${f}`).find(existsSync);
if (!gradle) throw new Error("android/app/build.gradle not found: did `cap add android` run?");
const kts = gradle.endsWith(".kts");
patch(gradle,
  (s) => s.replace(/versionCode\s*=?\s*\d+/, kts ? `versionCode = ${versionCode}` : `versionCode ${versionCode}`)
          .replace(/versionName\s*=?\s*"[^"]*"/, kts ? `versionName = "${ver}"` : `versionName "${ver}"`),
  (s) => new RegExp(`versionCode\\s*=?\\s*${versionCode}\\b`).test(s) && s.includes(`"${ver}"`), "version stamp");
console.log(`patched android project: version ${ver} (code ${versionCode})`);
