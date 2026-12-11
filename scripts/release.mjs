#!/usr/bin/env node
// Release helper: makes the "tag doesn't match the version" mistake impossible.
//   node scripts/release.mjs check          verify everything is ready to release (changes nothing)
//   node scripts/release.mjs tag            check, then create + push tag v<version> (asks first; --yes skips the prompt)
//   node scripts/release.mjs tag --dry-run  show what would happen
// The tag is ALWAYS derived from package.json, never typed by hand.
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import readline from "node:readline/promises";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");

/** Every place a version number lives. They must all agree. */
export function readVersions() {
  return {
    "package.json": JSON.parse(read("package.json")).version,
    "desktop/package.json": JSON.parse(read("desktop/package.json")).version,
    "mobile/package.json": JSON.parse(read("mobile/package.json")).version,
    "web/sw.js (VERSION)": read("web/sw.js").match(/VERSION = "([^"]+)"/)?.[1],
  };
}
export function versionProblems(versions = readVersions(), changelog = read("CHANGELOG.md")) {
  const problems = [], vals = Object.values(versions), want = versions["package.json"];
  if (new Set(vals).size !== 1) problems.push(`versions disagree: ${Object.entries(versions).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  if (!/^\d+\.\d+\.\d+$/.test(want)) problems.push(`package.json version "${want}" is not MAJOR.MINOR.PATCH`);
  const hasChangelogEntry = changelog
  .split(/\r?\n/)
  .some((line) => {
    const heading = /^##\s+(\S+)/.exec(line);
    return heading?.[1] === want;
  });

if (!hasChangelogEntry) {
  problems.push(`CHANGELOG.md has no "## ${want}" section`);
}
  return problems;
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
  if (!["check", "tag"].includes(cmd)) { console.log("usage: node scripts/release.mjs check | tag [--dry-run] [--yes]"); process.exit(2); }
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
