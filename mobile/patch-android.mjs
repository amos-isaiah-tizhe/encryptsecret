// Run after `npx cap add android`. Hardens the generated project and stamps the version.
//   VERSION=2.0.0 node patch-android.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const ver = process.env.VERSION || JSON.parse(readFileSync("package.json", "utf8")).version;
const m = ver.match(/^(\d+)\.(\d+)\.(\d+)/);
if (!m) throw new Error(`bad VERSION "${ver}"`);
const versionCode = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);

const edit = (file, fn) => { const s = readFileSync(file, "utf8"), n = fn(s); if (n === s) throw new Error(`patch had no effect: ${file}`); writeFileSync(file, n); };
const app = "android/app";

// 1. no cloud/device backups of app data; no cleartext traffic
edit(`${app}/src/main/AndroidManifest.xml`, (s) =>
  s.replace(/android:allowBackup="true"/, 'android:allowBackup="false"')
   .replace(/<application/, '<application android:usesCleartextTraffic="false"'));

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
const gradle = ["build.gradle", "build.gradle.kts"].map((f) => `${app}/${f}`).find((f) => { try { readFileSync(f); return true; } catch { return false; } });
edit(gradle, (s) => s.replace(/versionCode\s*=?\s*\d+/, `versionCode ${versionCode}`).replace(/versionName\s*=?\s*"[^"]*"/, `versionName "${ver}"`));
console.log(`patched android project: version ${ver} (code ${versionCode})`);
