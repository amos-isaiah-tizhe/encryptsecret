#!/usr/bin/env node
// Release helper: makes the "tag doesn't match the version" mistake impossible.
//   node scripts/release.mjs bump 3.0.2     set the version EVERYWHERE (3 package.json, 3 lockfiles, web/sw.js) + CHANGELOG stub
//   node scripts/release.mjs check          verify everything is ready to release (changes nothing)
//   node scripts/release.mjs tag            check, then create + push tag v<version> (asks first; --yes skips the prompt)
//   node scripts/release.mjs tag --dry-run  show what would happen
// The tag is ALWAYS derived from package.json, never typed by hand.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import readline from "node:readline/promises";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");

/** Every place a version number lives. They must all agree. */
export function readVersions(root = ROOT) {
  const rd = (f) => readFileSync(path.join(root, f), "utf8");
  const v = {
    "package.json": JSON.parse(rd("package.json")).version,
    "desktop/package.json": JSON.parse(rd("desktop/package.json")).version,
    "mobile/package.json": JSON.parse(rd("mobile/package.json")).version,
    "web/sw.js (VERSION)": rd("web/sw.js").match(/VERSION = "([^"]+)"/)?.[1],
  };
  // npm records the project's own version inside each lockfile (twice). It never breaks installs, but a stale one
  // makes the next `npm install` rewrite the file and leaves a dirty working tree that blocks `check`.
  for (const f of ["package-lock.json", "desktop/package-lock.json", "mobile/package-lock.json"]) {
    if (!existsSync(path.join(root, f))) continue; // lockfiles are optional
    const lock = JSON.parse(rd(f));
    v[f] = lock.version;
    if (lock.packages?.[""]) v[`${f} (root package)`] = lock.packages[""].version;
  }
  return v;
}

/** The text of the `## <version>` section of the changelog, or null. */
function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/), out = [];
  let inside = false;
  for (const line of lines) {
    const h = /^##\s+(\S+)/.exec(line);
    if (h) { if (inside) break; inside = h[1] === version; }
    if (inside) out.push(line);
  }
  return inside || out.length ? out.join("\n") : null;
}

export function versionProblems(versions = readVersions(), changelog = read("CHANGELOG.md")) {
  const problems = [], vals = Object.values(versions), want = versions["package.json"];
  if (new Set(vals).size !== 1) problems.push(`versions disagree: ${Object.entries(versions).map(([k, v]) => `${k}=${v}`).join(", ")}. Fix: node scripts/release.mjs bump ${want}`);
  if (!/^\d+\.\d+\.\d+$/.test(want)) problems.push(`package.json version "${want}" is not MAJOR.MINOR.PATCH`);
  const section = changelogSection(changelog, want);
  if (section === null) problems.push(`CHANGELOG.md has no "## ${want}" section`);
  else if (/\bTODO\b/.test(section)) problems.push(`CHANGELOG.md "## ${want}" still contains the TODO placeholder: describe the release first`);
  return problems;
}

const semver = (v) => v.split(".").map(Number);
const isOlder = (a, b) => { const [x, y] = [semver(a), semver(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };

/**
 * Sets the version in every place at once. Plans and validates ALL edits first, then writes, so a surprise in one
 * file can never leave the project half-bumped. Only the version strings change (no JSON reformatting).
 * Running it with the current version is a safe "sync" that repairs drifted lockfiles.
 */
export function bumpVersion(root, version, date = new Date().toISOString().slice(0, 10)) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not MAJOR.MINOR.PATCH (example: 3.0.2)`);
  const current = readVersions(root)["package.json"];
  if (isOlder(version, current)) throw new Error(`${version} is older than the current version ${current}; releases only go forward`);

  const rd = (f) => readFileSync(path.join(root, f), "utf8");
  const VER = /("version"\s*:\s*")[^"]*(")/g;
  const setFirst = (text, count) => { let i = 0; return text.replace(VER, (m, a, b) => (i++ < count ? a + version + b : m)); };
  const plan = []; // [file, newText]

  for (const f of ["package.json", "desktop/package.json", "mobile/package.json"]) {
    const after = setFirst(rd(f), 1);
    if (JSON.parse(after).version !== version) throw new Error(`${f}: could not locate the top-level "version"`);
    plan.push([f, after]);
  }
  for (const f of ["package-lock.json", "desktop/package-lock.json", "mobile/package-lock.json"]) {
    if (!existsSync(path.join(root, f))) continue;
    const after = setFirst(rd(f), 2), lock = JSON.parse(after);
    if (lock.version !== version || (lock.packages?.[""] && lock.packages[""].version !== version)) throw new Error(`${f}: unexpected layout; run "npm version ${version} --no-git-tag-version --allow-same-version" in its folder instead`);
    plan.push([f, after]);
  }
  const sw = rd("web/sw.js");
  if ((sw.match(/VERSION = "[^"]+"/g) || []).length !== 1) throw new Error('web/sw.js: expected exactly one `VERSION = "…"`');
  plan.push(["web/sw.js", sw.replace(/VERSION = "[^"]+"/, `VERSION = "${version}"`)]);

  const cl = rd("CHANGELOG.md");
  if (changelogSection(cl, version) === null) {
    const m = /^# Changelog[ \t]*\r?\n(\r?\n)?/m.exec(cl);
    if (!m) throw new Error('CHANGELOG.md: could not find the "# Changelog" heading to insert under');
    const nl = cl.includes("\r\n") ? "\r\n" : "\n";
    const stub = `## ${version} — ${date}${nl}### Changed${nl}- TODO: describe what changed in this release.${nl}${nl}`;
    plan.push(["CHANGELOG.md", cl.slice(0, m.index + m[0].length) + (m[1] ? "" : nl) + stub + cl.slice(m.index + m[0].length)]);
  }

  const touched = [];
  for (const [f, after] of plan) if (after !== rd(f)) { writeFileSync(path.join(root, f), after); touched.push(f); }
  return touched;
}

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
const tryGit = (...args) => { try { return git(...args); } catch { return null; } };

function check() {
  const problems = versionProblems(), version = readVersions()["package.json"], tag = `v${version}`;
  if (!existsSync(path.join(ROOT, ".git"))) problems.push("not a git checkout");
  else {
    const branch = tryGit("rev-parse", "--abbrev-ref", "HEAD");
    if (branch !== "main") problems.push(`you are on "${branch}"; release from main`);
    if (git("status", "--porcelain")) problems.push("you have uncommitted changes (commit or stash them first)");
    tryGit("fetch", "origin", "--quiet");
    const behind = tryGit("rev-list", "--count", "HEAD..origin/main"), ahead = tryGit("rev-list", "--count", "origin/main..HEAD");
    if (behind && behind !== "0") problems.push(`main is ${behind} commit(s) behind origin/main: run "git pull"`);
    if (ahead && ahead !== "0") problems.push(`main has ${ahead} commit(s) that are not pushed yet: run "git push" first, or the release would miss them`);
    if (tryGit("tag", "--list", tag)) problems.push(`tag ${tag} already exists locally. Bump the version, or delete the tag: git tag -d ${tag}`);
    if (tryGit("ls-remote", "--tags", "origin", tag)) problems.push(`tag ${tag} already exists on GitHub. Bump the version, or: git push origin --delete ${tag}`);
  }
  return { problems, version, tag };
}

async function main() {
  const [cmd, ...flags] = process.argv.slice(2);
  if (cmd === "bump") {
    if (!flags[0]) { console.error("usage: node scripts/release.mjs bump <MAJOR.MINOR.PATCH>   e.g. bump 3.0.2"); process.exit(2); }
    const touched = bumpVersion(ROOT, flags[0]);
    console.log(touched.length ? `✓ Version ${flags[0]} set in:\n${touched.map((f) => `  - ${f}`).join("\n")}` : `✓ Everything already says ${flags[0]}; nothing to change.`);
    if (touched.includes("CHANGELOG.md")) console.log("\nNext: open CHANGELOG.md and replace the TODO line with what really changed. Tests and `check` refuse to pass until you do.");
    return;
  }
  if (!["check", "tag"].includes(cmd)) { console.log("usage: node scripts/release.mjs bump <version> | check | tag [--dry-run] [--yes]"); process.exit(2); }
  const { problems, version, tag } = check();
  if (problems.length) { console.error(`✗ Not ready to release ${tag}:\n` + problems.map((p) => `  - ${p}`).join("\n")); process.exit(1); }
  console.log(`✓ Ready: version ${version} is consistent everywhere, main is clean and pushed, ${tag} is free.`);
  if (cmd === "check") return;
  if (flags.includes("--dry-run")) { console.log(`(dry run) would run: git tag -a ${tag} && git push origin ${tag}`); return; }
  if (!flags.includes("--yes")) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ok = (await rl.question(`Create and push tag ${tag}? This starts the Release build. [y/N] `)).trim().toLowerCase(); rl.close();
    if (ok !== "y") { console.log("Cancelled."); return; }
  }
  git("tag", "-a", tag, "-m", `EncryptSecret ${tag}`); git("push", "origin", tag);
  console.log(`✓ Pushed ${tag}. Watch it build: Actions → Release. In ~10–20 minutes it appears under Releases.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });
