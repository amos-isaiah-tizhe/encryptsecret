// Shared by the browser, the server, the CLI and the desktop/mobile apps.
// Keep this file dependency-free and free of DOM/Node APIs.

export const PAYLOAD_VERSION = 2;

// Password-derived keys (only used when the sender sets a lock password).
export const PBKDF2_ITERATIONS = 600_000;
export const PBKDF2_MIN_ITER   = 300_000;   // server rejects anything outside
export const PBKDF2_MAX_ITER   = 2_000_000; // this range (DoS guard for readers)
export const MIN_LOCK_PASSWORD = 8;

// Plaintext is padded to a multiple of this many bytes before encryption
// so the stored ciphertext only reveals a coarse size bucket.
export const PAD_BLOCK = 256;

export const EXPIRY_HOURS     = [1, 2, 6, 12, 24, 72, 168];
export const MAX_VIEWS_OPTIONS = [1, 2, 3, 5, 10];

export const TYPES = {
  note:     { label: "note",     maxChars: 5000,  readPath: "read.html" },
  password: { label: "password", maxChars: 500,   readPath: "read-encryptpass.html" },
  paste:    { label: "paste",    maxChars: 20000, readPath: "read-pastebin.html" },
};

// Largest base64 ciphertext the server will accept for a type.
// Worst case is 3 UTF-8 bytes per UTF-16 unit, + 4-byte length prefix,
// + (PAD_BLOCK - 1) padding, + 16-byte GCM tag.
export function maxCipherBase64Length(type) {
  const bytes = TYPES[type].maxChars * 3 + 4 + (PAD_BLOCK - 1) + 16;
  return Math.ceil(bytes / 3) * 4;
}
