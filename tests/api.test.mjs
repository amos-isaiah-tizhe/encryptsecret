import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../server/lib/handler.mjs";
import { createMemoryStore } from "../server/lib/memory-store.mjs";
import { ipKey } from "../server/lib/ip.mjs";
import { encrypt, decrypt, seal, unseal, generateRandomKey } from "../web/assets/js/crypto.js";
import { MAX_ATTACHMENT_BYTES } from "../web/assets/js/constants.js";

const ORIGIN = "https://example.test";
function setup(envExtra = {}) {
  let t = new Date("2026-12-08T10:00:00Z");
  const clock = () => t;
  const store = createMemoryStore({ clock });
  const env = { IP_HASH_SECRET: "test-secret", ...envExtra };
  const call = (method, path, { body, headers = {}, ip = "203.0.113.9", raw } = {}) =>
    handleRequest(new Request(ORIGIN + path, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    }), { store, ip, env, now: clock });
  return { call, store, advance: (ms) => { t = new Date(t.getTime() + ms); } };
}
const json = async (r) => ({ status: r.status, headers: r.headers, body: await r.json() });
async function mk(type = "note", { password, maxViews, expiryHours = 24 } = {}) {
  const key = password ? undefined : generateRandomKey();
  const payload = await encrypt("top secret", { type, key, password });
  return { key, body: { type, expiryHours, hasPassword: Boolean(password), payload, ...(maxViews ? { maxViews } : {}) } };
}
// generous limits for tests that aren't about limiting
const LOOSE = { RATE_LIMIT_CREATE_PER_MIN: "1000", RATE_LIMIT_CREATE_PER_HOUR: "1000", RATE_LIMIT_READ_PER_MIN: "1000" };

test("full lifecycle: create → peek → consume → gone (burn after reading)", async () => {
  const { call } = setup(LOOSE);
  const { key, body } = await mk();
  const c = await json(await call("POST", "/api/notes", { body }));
  assert.equal(c.status, 201); assert.match(c.body.id, /^[A-Za-z0-9_-]{22}$/);

  const peek = await json(await call("GET", `/api/notes/${c.body.id}`));
  assert.equal(peek.status, 200);
  assert.deepEqual(Object.keys(peek.body).sort(), ["attachmentBytes", "expiresAt", "hasAttachment", "hasPassword", "type", "viewsLeft"]); // no ciphertext, no IP
  assert.equal(peek.body.viewsLeft, 1);

  const got = await json(await call("POST", `/api/notes/${c.body.id}/consume`));
  assert.equal(got.status, 200);
  assert.equal(await decrypt(got.body.payload, { type: "note", key }), "top secret");

  assert.equal((await call("GET", `/api/notes/${c.body.id}`)).status, 404);
  assert.equal((await call("POST", `/api/notes/${c.body.id}/consume`)).status, 404);
});

test("peek never burns; GET on /consume is rejected (link-preview bots can't burn notes)", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk();
  const { body: c } = await json(await call("POST", "/api/notes", { body }));
  for (let i = 0; i < 3; i++) assert.equal((await call("GET", `/api/notes/${c.id}`)).status, 200);
  assert.equal((await call("GET", `/api/notes/${c.id}/consume`)).status, 405);
  assert.equal((await call("GET", `/api/notes/${c.id}`)).status, 200);
});

test("concurrent consumers: exactly one wins the last view", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk();
  const { body: c } = await json(await call("POST", "/api/notes", { body }));
  const results = await Promise.all(Array.from({ length: 10 }, () => call("POST", `/api/notes/${c.id}/consume`)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 404).length, 9);
});

test("maxViews = 3 allows exactly three reads and reports viewsLeft", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk("paste", { maxViews: 3 });
  const { body: c } = await json(await call("POST", "/api/notes", { body }));
  const left = [];
  for (let i = 0; i < 3; i++) left.push((await json(await call("POST", `/api/notes/${c.id}/consume`))).body.viewsLeft);
  assert.deepEqual(left, [2, 1, 0]);
  assert.equal((await call("POST", `/api/notes/${c.id}/consume`)).status, 404);
});

test("password notes round-trip and are flagged hasPassword", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk("password", { password: "correct horse" });
  const { body: c } = await json(await call("POST", "/api/notes", { body }));
  assert.equal((await json(await call("GET", `/api/notes/${c.id}`))).body.hasPassword, true);
  const got = await json(await call("POST", `/api/notes/${c.id}/consume`));
  assert.equal(await decrypt(got.body.payload, { type: "password", password: "correct horse" }), "top secret");
});

test("expiry is enforced server-side", async () => {
  const { call, advance } = setup(LOOSE);
  const { body } = await mk("note", { expiryHours: 1 });
  const { body: c } = await json(await call("POST", "/api/notes", { body }));
  advance(59 * 60_000);
  assert.equal((await call("GET", `/api/notes/${c.id}`)).status, 200);
  advance(2 * 60_000);
  assert.equal((await call("GET", `/api/notes/${c.id}`)).status, 404);
  assert.equal((await call("POST", `/api/notes/${c.id}/consume`)).status, 404);
});

test("rate limit: 4th create in a minute → 429 with Retry-After; recovers next window; per-IP", async () => {
  const { call, advance } = setup(); // defaults: 3/min
  const { body } = await mk();
  for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/notes", { body })).status, 201);
  const r = await call("POST", "/api/notes", { body });
  assert.equal(r.status, 429); assert.ok(Number(r.headers.get("retry-after")) >= 1);
  assert.equal((await call("POST", "/api/notes", { body, ip: "198.51.100.7" })).status, 201); // other IP unaffected
  advance(61_000);
  assert.equal((await call("POST", "/api/notes", { body })).status, 201);
});

test("rate limit can't be dodged by the client: no client-supplied IP fields are accepted", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk();
  const r = await json(await call("POST", "/api/notes", { body: { ...body, created_by_ip: "1.2.3.4" } }));
  assert.equal(r.status, 400);
  const r2 = await json(await call("POST", "/api/notes", { body, headers: { "x-forwarded-for": "9.9.9.9" } }));
  assert.equal(r2.status, 201);
});

test("validation rejects bad input", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk();
  const cases = {
    "bad type":       { ...body, type: "evil" },
    "bad expiry":     { ...body, expiryHours: 9999 },
    "bad views":      { ...body, maxViews: 500 },
    "hasPassword!=bool": { ...body, hasPassword: "yes" },
    "kdf/hasPassword mismatch": { ...body, hasPassword: true },
    "bad base64":     { ...body, payload: { ...body.payload, cipher: "not base64!!" } },
    "bad iv":         { ...body, payload: { ...body.payload, iv: "AAAA" } },
    "extra payload key": { ...body, payload: { ...body.payload, admin: true } },
    "proto key":      JSON.parse('{"type":"note","expiryHours":24,"hasPassword":false,"__proto__":{"x":1},"payload":{}}'),
    "array body":     [],
  };
  for (const [name, b] of Object.entries(cases)) {
    const r = await call("POST", "/api/notes", { body: b });
    assert.equal(r.status, 400, name);
  }
  const huge = { ...body, payload: { ...body.payload, cipher: "A".repeat(200_000) } };
  assert.equal((await call("POST", "/api/notes", { body: huge })).status, 400); // over per-type cap
  const pw = await mk("note", { password: "correct horse" });
  assert.equal((await call("POST", "/api/notes", { body: { ...pw.body, payload: { ...pw.body.payload, iter: 1 } } })).status, 400);
});

test("content-type and body-size guards", async () => {
  const { call } = setup(LOOSE);
  assert.equal((await call("POST", "/api/notes", { raw: "{}", headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await call("POST", "/api/notes", { raw: "{nope", headers: { "content-type": "application/json" } })).status, 400);
  assert.equal((await call("POST", "/api/notes", { raw: "x".repeat(5_200_000), headers: { "content-type": "application/json" } })).status, 413); // above the attachment-aware cap
});

test("CORS: same-origin and listed app origins allowed; others blocked", async () => {
  const { call } = setup({ ...LOOSE, ALLOWED_ORIGINS: "https://app.example" });
  assert.equal((await call("GET", "/api/health", { headers: { origin: ORIGIN } })).status, 200);
  const app = await call("GET", "/api/health", { headers: { origin: "app://encryptsecret" } });
  assert.equal(app.headers.get("access-control-allow-origin"), "app://encryptsecret");
  assert.equal((await call("GET", "/api/health", { headers: { origin: "https://app.example" } })).status, 200);
  assert.equal((await call("GET", "/api/health", { headers: { origin: "https://evil.example" } })).status, 403);
  const pre = await call("OPTIONS", "/api/notes", { headers: { origin: "app://encryptsecret" } });
  assert.equal(pre.status, 204);
  assert.equal((await call("OPTIONS", "/api/notes", { headers: { origin: "https://evil.example" } })).status, 403);
});

test("sender status receipt: token required; waiting → opened → destroyed; expired", async () => {
  const { call, advance } = setup(LOOSE);
  const { body } = await mk("note", { maxViews: 2, expiryHours: 1 });
  const c = (await json(await call("POST", "/api/notes", { body }))).body;
  const st = async (token) => json(await call("GET", `/api/notes/${c.id}/status`, { headers: token ? { "x-status-token": token } : {} }));
  assert.equal((await st()).status, 404);
  assert.equal((await st("wrong-token")).status, 404);
  assert.equal((await st(c.statusToken)).body.status, "waiting");
  await call("POST", `/api/notes/${c.id}/consume`);
  const opened = await st(c.statusToken);
  assert.equal(opened.body.status, "opened"); assert.ok(opened.body.openedAt);
  await call("POST", `/api/notes/${c.id}/consume`);
  assert.equal((await st(c.statusToken)).body.status, "destroyed");

  const c2 = (await json(await call("POST", "/api/notes", { body }))).body;
  advance(2 * 3_600_000);
  const exp = await json(await call("GET", `/api/notes/${c2.id}/status`, { headers: { "x-status-token": c2.statusToken } }));
  assert.equal(exp.body.status, "expired");
});

test("unknown/invalid ids look identical; routes & methods", async () => {
  const { call } = setup(LOOSE);
  assert.equal((await call("GET", "/api/notes/short")).status, 404);
  assert.equal((await call("GET", "/api/notes/" + "A".repeat(22))).status, 404);
  assert.equal((await call("GET", "/api/nope")).status, 404);
  assert.equal((await call("GET", "/api/notes")).status, 405);
  assert.equal((await call("DELETE", "/api/notes/" + "A".repeat(22))).status, 405);
});

test("responses are never cacheable; server refuses to run without IP_HASH_SECRET", async () => {
  const { call } = setup(LOOSE);
  assert.equal((await call("GET", "/api/health")).headers.get("cache-control"), "no-store");
  const store = createMemoryStore();
  const r = await handleRequest(new Request(ORIGIN + "/api/notes/" + "A".repeat(22)), { store, ip: "1.1.1.1", env: {} });
  assert.equal(r.status, 500);
});

test("no IP address is stored anywhere", async () => {
  const { call, store } = setup(LOOSE);
  const { body } = await mk();
  await call("POST", "/api/notes", { body, ip: "203.0.113.77" });
  assert.ok(!JSON.stringify([...store._debug.notes.values(), ...store._debug.receipts.values()]).includes("203.0.113.77"));
});

test("ipKey: IPv4, IPv4-mapped, IPv6 bucketed to /64", () => {
  assert.equal(ipKey("203.0.113.9"), "203.0.113.9");
  assert.equal(ipKey("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(ipKey("2001:db8:abcd:12::1"), "2001:0db8:abcd:0012::/64");
  assert.equal(ipKey("2001:db8:abcd:12:ffff:ffff:ffff:ffff"), "2001:0db8:abcd:0012::/64");
  assert.equal(ipKey("::1"), "0000:0000:0000:0000::/64");
  assert.equal(ipKey(undefined), "unknown");
});

// ───────────── attachments ─────────────
async function mkFile(type = "note", bytes = 5000, extra = {}) {
  const key = generateRandomKey();
  const file = { name: "secret-plan.pdf", mime: "application/pdf", bytes: Uint8Array.from({ length: bytes }, (_, i) => i & 255) };
  const sealed = await seal({ type, text: "with file", file, key });
  return { key, file, body: { type, expiryHours: 24, hasPassword: false, ...sealed, ...extra } };
}

test("attachment: create → peek shows only size, never content or name → consume returns the blob → decrypts", async () => {
  const { call } = setup(LOOSE);
  const { key, file, body } = await mkFile();
  const c = await json(await call("POST", "/api/notes", { body }));
  assert.equal(c.status, 201);
  const peek = (await json(await call("GET", `/api/notes/${c.body.id}`))).body;
  assert.equal(peek.hasAttachment, true); assert.ok(peek.attachmentBytes > 5000);
  assert.ok(!JSON.stringify(peek).includes("secret-plan"));
  const got = (await json(await call("POST", `/api/notes/${c.body.id}/consume`))).body;
  assert.ok(got.attachment && got.attachment.cipher);
  const out = await unseal({ type: "note", payload: got.payload, attachment: got.attachment, key });
  assert.equal(out.file.name, "secret-plan.pdf"); assert.deepEqual(out.file.bytes, file.bytes);
  assert.equal((await call("POST", `/api/notes/${c.body.id}/consume`)).status, 404); // file is burned with the note
});

test("notes without attachments report hasAttachment:false and return no attachment field", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mk();
  const c = (await json(await call("POST", "/api/notes", { body }))).body;
  const peek = (await json(await call("GET", `/api/notes/${c.id}`))).body;
  assert.deepEqual([peek.hasAttachment, peek.attachmentBytes], [false, 0]);
  assert.ok(!("attachment" in (await json(await call("POST", `/api/notes/${c.id}/consume`))).body));
});

test("attachment validation: wrong type, bad shape, bad base64, oversize, wrong version", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mkFile();
  const pw = await mk("password", { password: "correct horse" });
  const cases = {
    "password notes cannot carry files": { ...pw.body, attachment: body.attachment },
    "extra key": { ...body, attachment: { ...body.attachment, name: "x.pdf" } },
    "bad base64": { ...body, attachment: { ...body.attachment, cipher: "not base64!!!!" } },
    "bad length (not %4)": { ...body, attachment: { ...body.attachment, cipher: body.attachment.cipher.slice(0, -1).replace(/=+$/, "A").slice(0, 41) } },
    "bad iv": { ...body, attachment: { ...body.attachment, iv: "AAAA" } },
    "wrong version": { ...body, attachment: { ...body.attachment, v: 2 } },
    "not an object": { ...body, attachment: "AAAA" },
    "oversize": { ...body, attachment: { ...body.attachment, cipher: "A".repeat(Math.ceil((MAX_ATTACHMENT_BYTES * 1.4) / 4) * 4) } },
  };
  for (const [name, b] of Object.entries(cases)) {
    const r = await call("POST", "/api/notes", { body: b });
    assert.ok([400, 413].includes(r.status), `${name} → ${r.status}`);
  }
});

test("a maximum-size file (3 MiB) is accepted end to end", async () => {
  const { call } = setup(LOOSE);
  const { key, body } = await mkFile("paste", MAX_ATTACHMENT_BYTES);
  const c = await json(await call("POST", "/api/notes", { body }));
  assert.equal(c.status, 201);
  const got = (await json(await call("POST", `/api/notes/${c.body.id}/consume`))).body;
  assert.equal((await unseal({ type: "paste", payload: got.payload, attachment: got.attachment, key })).file.size, MAX_ATTACHMENT_BYTES);
});

test("request bodies beyond the attachment-aware cap are refused (413) before parsing", async () => {
  const { call } = setup(LOOSE);
  assert.equal((await call("POST", "/api/notes", { raw: "x".repeat(5_200_000), headers: { "content-type": "application/json" } })).status, 413);
});

test("attachments have their own hourly allowance (default 10) on top of the create limits", async () => {
  const { call } = setup({ ...LOOSE, RATE_LIMIT_ATTACH_PER_HOUR: "2" });
  const { body } = await mkFile();
  assert.equal((await call("POST", "/api/notes", { body })).status, 201);
  assert.equal((await call("POST", "/api/notes", { body })).status, 201);
  const third = await call("POST", "/api/notes", { body });
  assert.equal(third.status, 429); assert.ok(Number(third.headers.get("retry-after")) >= 1);
  const plain = await mk(); // plain notes are not affected by the attachment allowance
  assert.equal((await call("POST", "/api/notes", { body: plain.body })).status, 201);
});

test("sender receipt works for notes with attachments", async () => {
  const { call } = setup(LOOSE);
  const { body } = await mkFile();
  const c = (await json(await call("POST", "/api/notes", { body }))).body;
  await call("POST", `/api/notes/${c.id}/consume`);
  const st = (await json(await call("GET", `/api/notes/${c.id}/status`, { headers: { "x-status-token": c.statusToken } }))).body;
  assert.equal(st.status, "destroyed");
});
