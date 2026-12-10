import test from "node:test";
import assert from "node:assert/strict";
import { encrypt, decrypt, seal, unseal, generateRandomKey, normalizePassword, DecryptError } from "../web/assets/js/crypto.js";
import { MAX_ATTACHMENT_BYTES } from "../web/assets/js/constants.js";

test("link-key round trip (unicode, emoji, newlines)", async () => {
  const key = generateRandomKey();
  const msg = "héllo — 你好 🔐\nline2\t<b>& 'quotes' \"x\"";
  const p = await encrypt(msg, { type: "note", key });
  assert.equal(p.v, 3); assert.equal(p.kdf, "raw");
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

const bytesOf = (n, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);

test("seal/unseal: message + file round-trip; name, MIME and size are inside the ciphertext", async () => {
  const key = generateRandomKey(), bytes = bytesOf(100_000);
  const { payload, attachment } = await seal({ type: "note", text: "see attached", file: { name: "Q3 report — final.pdf", mime: "application/pdf", bytes }, key });
  // Search the DECODED bytes for the full name / MIME string (a 3-letter substring like "pdf" would show up in
  // ~133k random base64 chars by chance, which made an earlier version of this check flaky).
  for (const blob of [payload, attachment]) {
    const bin = Buffer.from(blob.cipher, "base64").toString("latin1");
    assert.ok(!bin.includes("Q3 report") && !bin.includes("application/pdf") && !bin.includes("final.pdf"), "metadata must not appear in the stored blobs");
  }
  const out = await unseal({ type: "note", payload, attachment, key });
  assert.equal(out.text, "see attached");
  assert.deepEqual([out.file.name, out.file.mime, out.file.size], ["Q3 report — final.pdf", "application/pdf", 100_000]);
  assert.deepEqual(out.file.bytes, bytes);
});

test("attachment with password mode derives the key once and still round-trips", async () => {
  const { payload, attachment } = await seal({ type: "paste", text: "", file: { name: "a.bin", mime: "", bytes: bytesOf(5000) }, password: "correct horse" });
  assert.equal(payload.kdf, "pbkdf2-sha256"); assert.deepEqual(Object.keys(attachment).sort(), ["cipher", "iv", "v"]);
  const out = await unseal({ type: "paste", payload, attachment, password: "correct horse" });
  assert.equal(out.file.size, 5000); assert.equal(out.text, "");
  await assert.rejects(unseal({ type: "paste", payload, attachment, password: "wrong horse" }), DecryptError);
});

test("roles are bound: message and attachment ciphertexts cannot be swapped", async () => {
  const key = generateRandomKey();
  const { payload, attachment } = await seal({ type: "note", text: "hello", file: { name: "x", mime: "", bytes: bytesOf(300) }, key });
  const swapped = { payload: { ...payload, iv: attachment.iv, cipher: attachment.cipher }, attachment: { v: 3, iv: payload.iv, cipher: payload.cipher } };
  await assert.rejects(unseal({ type: "note", ...swapped, key }), DecryptError);
  await assert.rejects(unseal({ type: "paste", payload, attachment, key }), DecryptError);
});

test("a tampered attachment is rejected (each blob is authenticated separately)", async () => {
  const key = generateRandomKey();
  const a = await seal({ type: "note", text: "one", file: { name: "a", mime: "", bytes: bytesOf(400) }, key });
  const b = await seal({ type: "note", text: "two", file: { name: "b", mime: "", bytes: bytesOf(400, 9) }, key });
  const flipped = { ...a.attachment, cipher: a.attachment.cipher.slice(0, 40) + (a.attachment.cipher[40] === "A" ? "B" : "A") + a.attachment.cipher.slice(41) };
  await assert.rejects(unseal({ type: "note", payload: a.payload, attachment: flipped, key }), DecryptError);
  // (the two notes above deliberately share a key; real notes never do, so mixing blobs across notes fails to decrypt)
  assert.equal((await unseal({ type: "note", payload: a.payload, attachment: a.attachment, key })).file.name, "a");
  assert.equal((await unseal({ type: "note", payload: b.payload, attachment: b.attachment, key })).file.name, "b");
});

test("paste language lives inside the ciphertext", async () => {
  const key = generateRandomKey();
  const p = await encrypt("print(1)", { type: "paste", key, lang: "python" });
  assert.ok(!JSON.stringify(p).includes("python"));
  assert.equal((await unseal({ type: "paste", payload: p, key })).lang, "python");
  assert.equal((await unseal({ type: "note", payload: await encrypt("x", { type: "note", key }), key })).lang, null);
});

test("file size cap and header cap are enforced when sealing", async () => {
  const key = generateRandomKey();
  await assert.rejects(seal({ type: "note", text: "x", file: { name: "big", mime: "", bytes: new Uint8Array(MAX_ATTACHMENT_BYTES + 1) }, key }), /too large/);
  const big = await seal({ type: "note", text: "x", file: { name: "n".repeat(900), mime: "m".repeat(500), bytes: bytesOf(10) }, key }); // name/mime are truncated, not rejected
  assert.equal((await unseal({ type: "note", ...big, key })).file.name.length, 255);
});

test("a 3 MiB file round-trips (max size) and ciphertext hides the exact size within a 4 KiB bucket", async () => {
  const key = generateRandomKey();
  const a = await seal({ type: "note", text: "", file: { name: "m", mime: "", bytes: bytesOf(MAX_ATTACHMENT_BYTES) }, key });
  const out = await unseal({ type: "note", ...a, key });
  assert.equal(out.file.size, MAX_ATTACHMENT_BYTES);
  const s1 = await seal({ type: "note", text: "", file: { name: "m", mime: "", bytes: bytesOf(10_001) }, key });
  const s2 = await seal({ type: "note", text: "", file: { name: "m", mime: "", bytes: bytesOf(10_050) }, key });
  assert.equal(s1.attachment.cipher.length, s2.attachment.cipher.length);
});
