import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKIP = new Set(["node_modules", "dist", ".git", "release"]);
const TEXT = /\.(mjs|cjs|js|json|html|css|md|txt|toml|yml|yaml|py|sh|xml|webmanifest|example)$|Dockerfile$|^\.env\.example$|^_headers$/;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (TEXT.test(name)) yield p;
  }
}

test("netlify.toml omits ONLY the non-secret MONGODB_DB from the secrets scan", () => {
  const toml = readFileSync(path.join(ROOT, "netlify.toml"), "utf8");
  const m = toml.match(/^\s*SECRETS_SCAN_OMIT_KEYS\s*=\s*"([^"]*)"/m);
  assert.ok(m, "SECRETS_SCAN_OMIT_KEYS must be set, otherwise Netlify fails the build on MONGODB_DB");
  assert.deepEqual(m[1].split(",").map((s) => s.trim()), ["MONGODB_DB"], "never exclude real secrets (MONGODB_URI, IP_HASH_SECRET) from scanning");
});

test("no database credentials are committed (connection strings must use placeholders)", () => {
  const bad = [];
  for (const f of files(ROOT)) {
    const s = readFileSync(f, "utf8");
    // a connection string carrying an inline user:password pair with a real-looking password (placeholders start with < or $)
    for (const m of s.matchAll(/mongodb(?:\+srv)?:\/\/[^\s:@\/<$"'`]+:[^\s@<$"'`]+@/g)) bad.push(`${path.relative(ROOT, f)}: ${m[0].slice(0, 30)}…`);
  }
  assert.deepEqual(bad, []);
});

test("no private keys or obvious secret files are committed", () => {
  const bad = [];
  for (const f of files(ROOT)) if (/-----BEGIN (RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(readFileSync(f, "utf8"))) bad.push(path.relative(ROOT, f));
  assert.deepEqual(bad, []);
});
