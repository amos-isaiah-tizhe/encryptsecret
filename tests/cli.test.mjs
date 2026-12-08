// Integration: spawns the real standalone server (in-memory store) and drives it with the real CLI.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";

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
