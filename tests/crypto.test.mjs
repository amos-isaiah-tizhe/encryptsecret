import test from "node:test";
import assert from "node:assert/strict";
import { encrypt, decrypt, generateRandomKey, normalizePassword, DecryptError } from "../web/assets/js/crypto.js";

test("link-key round trip (unicode, emoji, newlines)", async () => {
  const key = generateRandomKey();
  const msg = "héllo — 你好 🔐\nline2\t<b>& 'quotes' \"x\"";
  const p = await encrypt(msg, { type: "note", key });
  assert.equal(p.v, 2); assert.equal(p.kdf, "raw");
  assert.equal(await decrypt(p, { type: "note", key }), msg);
});

test("secrets are NOT altered (regression: old sanitizer corrupted these)", async () => {
  const key = generateRandomKey();
  for (const s of ["P@ss<word>123", "a < b && c > d", "DB_CONNECTION=postgres://u:p@h/db",
                   "API_KEY=abc\nCONFIG=prod", "x=javascript:foo", "onload=alert(1)"]) {
    const p = await encrypt(s, { type: "password", key });
    assert.equal(await decrypt(p, { type: "password", key }), s);
  }
});

test("password round trip + NFKC/trim normalisation", async () => {
  const p = await encrypt("secret", { type: "note", password: "  Pässword１２３  " });
  assert.equal(p.kdf, "pbkdf2-sha256"); assert.equal(p.iter, 600000);
  assert.equal(await decrypt(p, { type: "note", password: "Pässword123" }), "secret");
});

test("wrong key / wrong password / tampering all throw DecryptError", async () => {
  const key = generateRandomKey();
  const p = await encrypt("hi", { type: "note", key });
  await assert.rejects(decrypt(p, { type: "note", key: generateRandomKey() }), DecryptError);
  await assert.rejects(decrypt(p, { type: "note", key: "short" }), DecryptError);
  const flipped = { ...p, cipher: p.cipher.slice(0, -6) + (p.cipher.at(-6) === "A" ? "B" : "A") + p.cipher.slice(-5) };
  await assert.rejects(decrypt(flipped, { type: "note", key }), DecryptError);
  const pw = await encrypt("hi", { type: "note", password: "correct horse" });
  await assert.rejects(decrypt(pw, { type: "note", password: "wrong horse" }), DecryptError);
  await assert.rejects(decrypt(pw, { type: "note" }), DecryptError);
});

test("type is bound as AAD (note ciphertext can't be opened as a paste)", async () => {
  const key = generateRandomKey();
  const p = await encrypt("hi", { type: "note", key });
  await assert.rejects(decrypt(p, { type: "paste", key }), DecryptError);
});

test("kdf confusion and out-of-range iterations are rejected", async () => {
  const key = generateRandomKey();
  const pw = await encrypt("x", { type: "note", password: "correct horse" });
  await assert.rejects(decrypt({ ...pw, iter: 10 }, { type: "note", password: "correct horse" }), DecryptError);
  await assert.rejects(decrypt({ ...pw, iter: 50_000_000 }, { type: "note", password: "correct horse" }), DecryptError);
  await assert.rejects(decrypt({ ...pw, kdf: "raw" }, { type: "note", key }), DecryptError);
  await assert.rejects(decrypt({ v: 1 }, { type: "note", key }), DecryptError);
});

test("ciphertext length only reveals a 256-byte bucket", async () => {
  const key = generateRandomKey();
  const a = await encrypt("a", { type: "note", key });
  const b = await encrypt("a".repeat(200), { type: "note", key });
  assert.equal(a.cipher.length, b.cipher.length);
  const c = await encrypt("a".repeat(300), { type: "note", key });
  assert.ok(c.cipher.length > a.cipher.length);
});

test("large payload (200 KB) — regression for base64 spread RangeError", async () => {
  const key = generateRandomKey();
  const big = "x".repeat(200_000);
  const p = await encrypt(big, { type: "paste", key });
  assert.equal(await decrypt(p, { type: "paste", key }), big);
});

test("fresh IV/key each time; encrypt() argument validation", async () => {
  const key = generateRandomKey();
  const a = await encrypt("same", { type: "note", key });
  const b = await encrypt("same", { type: "note", key });
  assert.notEqual(a.iv, b.iv); assert.notEqual(a.cipher, b.cipher);
  assert.notEqual(generateRandomKey(), generateRandomKey());
  await assert.rejects(encrypt("x", { type: "note" }));
  await assert.rejects(encrypt("x", { type: "note", key, password: "p" }));
  assert.equal(normalizePassword(" a "), "a");
});
