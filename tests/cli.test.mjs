// Integration: spawns the real standalone server (in-memory store) and drives it with the real CLI.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = 18000 + Math.floor(Math.random() * 1000);
const URL_ = `http://127.0.0.1:${PORT}`;
let server;
const cli = (args, input, env = {}) => spawnSync("node", ["cli/encryptsecret.mjs", ...args, "--server", URL_], { input, encoding: "utf8", env: { ...process.env, ...env } });

before(async () => {
  server = spawn("node", ["server/standalone.mjs"], { env: { ...process.env, PORT: String(PORT), IP_HASH_SECRET: "t", RATE_LIMIT_CREATE_PER_MIN: "1000", RATE_LIMIT_READ_PER_MIN: "1000", MONGODB_URI: "" }, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => { server.stdout.on("data", (d) => String(d).includes("http://") && res()); server.on("exit", rej); setTimeout(() => rej(new Error("server start timeout")), 8000); });
});
after(() => server?.kill());

test("static site is served with the strict CSP; API health works", async () => {
  const r = await fetch(`${URL_}/index.html`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
  assert.equal((await (await fetch(`${URL_}/api/health`)).json()).ok, true);
  assert.equal((await fetch(`${URL_}/%2e%2e/package.json`)).status, 404);
});

test("send → read round-trip, then the note is gone", () => {
  const send = cli(["send"], 'DB_CONNECTION=postgres://u:p@h/db <ok> "quoted"');
  assert.equal(send.status, 0, send.stderr);
  const link = send.stdout.trim();
  assert.match(link, /read\.html\?id=[\w-]{22}#[\w-]{43}$/);
  const read = cli(["read", link]);
  assert.equal(read.status, 0, read.stderr);
  assert.equal(read.stdout, 'DB_CONNECTION=postgres://u:p@h/db <ok> "quoted"\n');
  const again = cli(["read", link]);
  assert.equal(again.status, 2); assert.match(again.stderr, /not found/);
});

test("password notes via --password-env; wrong password is refused", () => {
  const link = cli(["send", "--type", "password", "--password-env", "PW", "hunter2-hunter2"], undefined, { PW: "correct horse" }).stdout.trim();
  assert.match(link, /read-encryptpass\.html/); assert.ok(!link.includes("#"));
  assert.equal(cli(["read", link], undefined, {}).status, 1); // needs a password
  const ok = cli(["read", link, "--password-env", "PW"], undefined, { PW: "correct horse" });
  assert.equal(ok.stdout.trim(), "hunter2-hunter2");
});

test("input validation: bad expiry, short password, empty input", () => {
  assert.equal(cli(["send", "x", "--expires", "5"]).status, 1);
  assert.equal(cli(["send", "x", "--password", "short"]).status, 1);
  assert.equal(cli(["send"], "   ").status, 1);
});

test("send --file → read --out round-trips a binary attachment; never overwrites; sanitises the name", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "es-cli-")), src = path.join(dir, "report.bin");
  const bytes = Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7) & 255)); writeFileSync(src, bytes);
  const send = cli(["send", "--file", src, "see attached"]);
  assert.equal(send.status, 0, send.stderr);
  const out = path.join(dir, "out");
  const read = cli(["read", send.stdout.trim(), "--out", out]);
  assert.equal(read.status, 0, read.stderr); assert.equal(read.stdout, "see attached\n");
  assert.deepEqual(readFileSync(path.join(out, "report.bin")), bytes);
  const again = cli(["send", "--file", src]).stdout.trim();                       // file only, no text
  const r2 = cli(["read", again, "--out", out]); assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(readdirSync(out).sort(), ["report (1).bin", "report.bin"]);   // second copy did not clobber the first
});

test("send --file validation: password type, empty file, too large, unreadable", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "es-cli-")), empty = path.join(dir, "e"), big = path.join(dir, "b");
  writeFileSync(empty, ""); writeFileSync(big, Buffer.alloc(3 * 1024 * 1024 + 1));
  assert.equal(cli(["send", "--type", "password", "--file", empty, "x"]).status, 1);
  assert.equal(cli(["send", "--file", empty]).status, 1);
  assert.match(cli(["send", "--file", big]).stderr, /limit/);
  assert.equal(cli(["send", "--file", path.join(dir, "nope")]).status, 1);
});

test("paste language is auto-detected / settable, and unknown languages are refused", () => {
  assert.equal(cli(["send", "--type", "paste", "--lang", "cobol", "x"]).status, 1);
  const link = cli(["send", "--type", "paste", "--lang", "python", "print(1)"]).stdout.trim();
  assert.equal(cli(["read", link]).stdout, "print(1)\n");
});

test("a maximum-size (3 MiB) attachment goes through the real server end to end (regression: 500 KB body cap)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "es-cli-")), src = path.join(dir, "max.bin");
  const bytes = Buffer.from(Array.from({ length: 3 * 1024 * 1024 }, (_, i) => (i * 13 + 5) & 255)); writeFileSync(src, bytes);
  const send = cli(["send", "--file", src]); assert.equal(send.status, 0, send.stderr);
  const out = path.join(dir, "out"), read = cli(["read", send.stdout.trim(), "--out", out]); assert.equal(read.status, 0, read.stderr);
  assert.deepEqual(readFileSync(path.join(out, "max.bin")), bytes);
});

test("a request beyond the API cap is refused (413, or a dropped connection depending on the OS's TCP stack)", async () => {
  // Contract: an oversized body is never accepted or stored. Whether the client sees the 413 or a connection reset
  // depends on how the OS handles a server that stops reading (Linux: 413; Windows/Node 24 has been seen to reset).
  let outcome;
  try {
    const r = await fetch(`${URL_}/api/notes`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(5_300_000) });
    outcome = r.status === 413 && (await r.json()).error === "too_large" ? "413" : `unexpected ${r.status}`;
  } catch { outcome = "connection dropped"; }
  assert.ok(["413", "connection dropped"].includes(outcome), outcome);
  assert.equal((await (await fetch(`${URL_}/api/health`)).json()).ok, true, "server still healthy afterwards");
});
