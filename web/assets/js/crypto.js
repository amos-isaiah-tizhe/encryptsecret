// ─────────────────────────────────────────────────────────────
// crypto.js — EncryptSecret payload format v2 (AES-256-GCM)
//
//  • Link-key mode (no lock password): a random 256-bit key is used
//    directly as the AES key. It lives only in the URL #fragment.
//  • Password mode: PBKDF2-HMAC-SHA256 → AES key. Iterations are stored
//    in the payload so they can be raised later without breaking reads.
//  • The note type is bound into the ciphertext as AAD, and plaintext is
//    length-padded, so size and type can't be silently altered/learned.
//
// Works unchanged in browsers, Node ≥ 18 (CLI, tests) and Electron/Capacitor.
// ─────────────────────────────────────────────────────────────
import {
  PAYLOAD_VERSION, PBKDF2_ITERATIONS, PBKDF2_MIN_ITER, PBKDF2_MAX_ITER, PAD_BLOCK,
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

const aad = (type) => enc.encode(`encryptsecret|v${PAYLOAD_VERSION}|${type}`);

// ── base64 helpers (chunked: String.fromCharCode(...bigArray) overflows the stack)
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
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

// ── length padding: [4-byte big-endian length][data][zero padding] → multiple of PAD_BLOCK
function pad(bytes) {
  const total = Math.ceil((4 + bytes.length) / PAD_BLOCK) * PAD_BLOCK;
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

async function importRawKey(keyStr, usages) {
  if (!KEY_RE.test(keyStr || "")) throw new DecryptError("Invalid key");
  return crypto.subtle.importKey("raw", fromB64Url(keyStr), "AES-GCM", false, usages);
}
async function derivePasswordKey(password, salt, iterations, usages) {
  const base = await crypto.subtle.importKey(
    "raw", enc.encode(normalizePassword(password)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, usages);
}

/**
 * Encrypt `plaintext` for a note of `type`.
 * Pass exactly one of: `key` (from generateRandomKey) or `password`.
 * Returns the JSON-serialisable payload the server stores verbatim.
 */
export async function encrypt(plaintext, { type, key, password }) {
  if (!type) throw new Error("type is required");
  if (Boolean(key) === Boolean(password)) throw new Error("Provide exactly one of key or password");

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = { v: PAYLOAD_VERSION };
  let aesKey;

  if (key) {
    payload.kdf = "raw";
    aesKey = await importRawKey(key, ["encrypt"]);
  } else {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    payload.kdf = "pbkdf2-sha256";
    payload.salt = toB64(salt);
    payload.iter = PBKDF2_ITERATIONS;
    aesKey = await derivePasswordKey(password, salt, PBKDF2_ITERATIONS, ["encrypt"]);
  }
  payload.iv = toB64(iv);

  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(type) },
    aesKey,
    pad(enc.encode(plaintext)),
  );
  payload.cipher = toB64(new Uint8Array(ct));
  return payload;
}

/**
 * Decrypt a payload. Pass `key` for kdf "raw", `password` for "pbkdf2-sha256".
 * Every failure (wrong secret, tampering, wrong type, bad format) throws DecryptError.
 */
export async function decrypt(payload, { type, key, password }) {
  try {
    if (!payload || payload.v !== PAYLOAD_VERSION) throw new DecryptError("Unsupported format");
    const iv = fromB64(payload.iv);
    if (iv.length !== 12) throw new DecryptError();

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

    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad(type) },
      aesKey,
      fromB64(payload.cipher),
    );
    return dec.decode(unpad(new Uint8Array(plain)));
  } catch (e) {
    throw e instanceof DecryptError ? e : new DecryptError();
  }
}
