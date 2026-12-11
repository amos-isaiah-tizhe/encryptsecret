import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderHeadersFile, CSP } from "../server/lib/security-headers.mjs";

test("web/_headers is in sync with security-headers.mjs (run `node scripts/gen-headers.mjs`)", () => {
  assert.equal(readFileSync(new URL("../web/_headers", import.meta.url), "utf8").replace(/\r\n/g, "\n"), renderHeadersFile());
});
test("CSP has no unsafe-inline/eval and no third-party script hosts", () => {
  assert.ok(!/unsafe-inline|unsafe-eval/.test(CSP));
  assert.match(CSP, /script-src 'self'(;|$)/);
  assert.ok(!/anthropic|flutterwave|supabase|ipapi/.test(CSP));
});
test("service worker version matches package.json", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const sw = readFileSync(new URL("../web/sw.js", import.meta.url), "utf8");
  assert.match(sw, new RegExp(`VERSION = "${pkg.version.replace(/\./g, "\\.")}"`));
});
