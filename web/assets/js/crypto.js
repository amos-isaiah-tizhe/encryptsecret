// ─────────────────────────────────────────────────────────────
// crypto.js — EncryptSecret payload format v3 (AES-256-GCM)
//
//  • Link-key mode (no lock password): a random 256-bit key is used directly as the AES key.
//    It lives only in the URL #fragment.
//  • Password mode: PBKDF2-HMAC-SHA256 → AES key (derived ONCE and reused for the file too).
//    Iterations are stored in the payload so they can be raised later without breaking reads.
//  • Plaintext is a container [u32 headerLen][header JSON][body], then length-padded. The header holds
//    metadata (paste language; for files: name, MIME type, size) so none of it is visible to the server.
//  • The note type and the *role* (message vs attachment) are bound in as AAD, so a ciphertext can't be
//    moved between types or swapped into the other slot.
//
// Works unchanged in browsers, Node ≥ 18 (CLI, tests) and Electron/Capacitor.
// ─────────────────────────────────────────────────────────────
import {
  PAYLOAD_VERSION, PBKDF2_ITERATIONS, PBKDF2_MIN_ITER, PBKDF2_MAX_ITER,
  PAD_BLOCK, ATTACHMENT_PAD_BLOCK, MAX_ATTACHMENT_BYTES, ATTACHMENT_HEADER_MAX, MESSAGE_HEADER_MAX,
} from "./constants.js";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

export class DecryptError extends Error {
  constructor(message = "Decryption failed") { super(message); this.name = "DecryptError"; }
}

// Applied identically on create and read so the same typed password always matches.
export function normalizePassword(p) {
  return String(p ?? "").normalize("NFKC").trim();
}

const aad = (type, role) => enc.encode(`encryptsecret|v${PAYLOAD_VERSION}|${type}${role === "attachment" ? "|attachment" : ""}`);

// ── base64 helpers (chunked: String.fromCharCode(...bigArray) overflows the stack)
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const toB64Url = (b) => toB64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64Url = (s) => fromB64(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));

const KEY_RE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url

/** Random 256-bit key for link-key mode, base64url (43 chars). */
export function generateRandomKey() {
  return toB64Url(crypto.getRandomValues(new Uint8Array(32)));
}

// ── padding: [4-byte big-endian length][data][zero padding] → multiple of `block`
function pad(bytes, block) {
  const total = Math.ceil((4 + bytes.length) / block) * block;
  const out = new Uint8Array(total);
  new DataView(out.buffer).setUint32(0, bytes.length);
  out.set(bytes, 4);
  return out;
}
function unpad(buf) {
  if (buf.length < 4) throw new DecryptError();
  const n = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(0);
  if (n > buf.length - 4) throw new DecryptError();
  return buf.subarray(4, 4 + n);
}

// ── container: [u32 headerLen][header JSON][body]
function pack(header, body, maxHeader) {
  const h = enc.encode(JSON.stringify(header));
  if (h.length > maxHeader) throw new Error("Header too large");
  const out = new Uint8Array(4 + h.length + body.length);
  new DataView(out.buffer).setUint32(0, h.length);
  out.set(h, 4); out.set(body, 4 + h.length);
  return out;
}
function unpack(buf, maxHeader) {
  if (buf.length < 4) throw new DecryptError();
  const hl = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(0);
  if (hl > maxHeader || hl > buf.length - 4) throw new DecryptError();
  let header;
  try { header = JSON.parse(dec.decode(buf.subarray(4, 4 + hl))); } catch { throw new DecryptError(); }
  if (header === null || typeof header !== "object" || Array.isArray(header)) throw new DecryptError();
  return { header, body: buf.subarray(4 + hl) };
}

async function importRawKey(keyStr, usages) {
  if (!KEY_RE.test(keyStr || "")) throw new DecryptError("Invalid key");
  return crypto.subtle.importKey("raw", fromB64Url(keyStr), "AES-GCM", false, usages);
}
async function derivePasswordKey(password, salt, iterations, usages) {
  const base = await crypto.subtle.importKey("raw", enc.encode(normalizePassword(password)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, usages);
}

async function encryptBlob(aesKey, type, role, plainBytes, block) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(type, role) }, aesKey, pad(plainBytes, block));
  return { iv: toB64(iv), cipher: toB64(new Uint8Array(ct)) };
}
async function decryptBlob(aesKey, type, role, blob) {
  const iv = fromB64(blob.iv);
  if (iv.length !== 12) throw new DecryptError();
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad(type, role) }, aesKey, fromB64(blob.cipher));
  return unpad(new Uint8Array(plain));
}

/**
 * Seal a message (and optionally one file) for a note of `type`.
 * Pass exactly one of `key` (from generateRandomKey) or `password`.
 *   file = { name, mime, bytes: Uint8Array }  (note/paste only; enforced server-side too)
 * Returns { payload, attachment? } — both JSON-serialisable and stored verbatim by the server.
 */
export async function seal({ type, text = "", lang, file, key, password }) {
  if (!type) throw new Error("type is required");
  if (Boolean(key) === Boolean(password)) throw new Error("Provide exactly one of key or password");
  if (file && file.bytes.length > MAX_ATTACHMENT_BYTES) throw new Error("File too large");

  const payload = { v: PAYLOAD_VERSION };
  let aesKey;
  if (key) {
    payload.kdf = "raw";
    aesKey = await importRawKey(key, ["encrypt"]);
  } else {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    payload.kdf = "pbkdf2-sha256"; payload.salt = toB64(salt); payload.iter = PBKDF2_ITERATIONS;
    aesKey = await derivePasswordKey(password, salt, PBKDF2_ITERATIONS, ["encrypt"]);
  }

  const msg = await encryptBlob(aesKey, type, "message", pack(lang ? { l: lang } : {}, enc.encode(text), MESSAGE_HEADER_MAX), PAD_BLOCK);
  payload.iv = msg.iv; payload.cipher = msg.cipher;

  let attachment;
  if (file) {
    const header = { n: String(file.name || "file").slice(0, 255), t: String(file.mime || "").slice(0, 100), s: file.bytes.length };
    const att = await encryptBlob(aesKey, type, "attachment", pack(header, file.bytes, ATTACHMENT_HEADER_MAX), ATTACHMENT_PAD_BLOCK);
    attachment = { v: PAYLOAD_VERSION, iv: att.iv, cipher: att.cipher };
  }
  return attachment ? { payload, attachment } : { payload };
}

/**
 * Open a payload (+ optional attachment). Every failure — wrong secret, tampering, wrong type, bad format —
 * throws DecryptError. Returns { text, lang, file: { name, mime, size, bytes } | null }.
 */
export async function unseal({ type, payload, attachment, key, password }) {
  try {
    if (!payload || payload.v !== PAYLOAD_VERSION) throw new DecryptError("Unsupported format");
    let aesKey;
    if (payload.kdf === "raw") {
      aesKey = await importRawKey(key, ["decrypt"]);
    } else if (payload.kdf === "pbkdf2-sha256") {
      const iter = payload.iter;
      if (!Number.isInteger(iter) || iter < PBKDF2_MIN_ITER || iter > PBKDF2_MAX_ITER) throw new DecryptError();
      const salt = fromB64(payload.salt);
      if (salt.length !== 16 || !password) throw new DecryptError();
      aesKey = await derivePasswordKey(password, salt, iter, ["decrypt"]);
    } else {
      throw new DecryptError("Unknown key derivation");
    }

    const m = unpack(await decryptBlob(aesKey, type, "message", payload), MESSAGE_HEADER_MAX);
    const result = { text: dec.decode(m.body), lang: typeof m.header.l === "string" ? m.header.l : null, file: null };

    if (attachment) {
      if (attachment.v !== PAYLOAD_VERSION) throw new DecryptError();
      const a = unpack(await decryptBlob(aesKey, type, "attachment", attachment), ATTACHMENT_HEADER_MAX);
      const { n, t, s } = a.header;
      if (typeof n !== "string" || typeof t !== "string" || s !== a.body.length) throw new DecryptError();
      result.file = { name: n, mime: t, size: s, bytes: a.body };
    }
    return result;
  } catch (e) {
    throw e instanceof DecryptError ? e : new DecryptError();
  }
}

/** Convenience wrappers for text-only use (CLI, tests). */
export async function encrypt(plaintext, { type, key, password, lang }) {
  return (await seal({ type, text: plaintext, lang, key, password })).payload;
}
export async function decrypt(payload, { type, key, password }) {
  return (await unseal({ type, payload, key, password })).text;
}
