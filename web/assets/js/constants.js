// Shared by the browser, the server, the CLI and the desktop/mobile apps.
// Keep this file dependency-free and free of DOM/Node APIs.

// v3: message plaintext is a small container (header + body) so paste language lives *inside* the
// ciphertext, and a second, separately encrypted blob can carry a file attachment.
export const PAYLOAD_VERSION = 3;

// Password-derived keys (only used when the sender sets a lock password).
export const PBKDF2_ITERATIONS = 600_000;
export const PBKDF2_MIN_ITER   = 300_000;   // server rejects anything outside
export const PBKDF2_MAX_ITER   = 2_000_000; // this range (DoS guard for readers)
export const MIN_LOCK_PASSWORD = 8;

// Plaintext is padded to a multiple of this many bytes before encryption
// so the stored ciphertext only reveals a coarse size bucket.
export const PAD_BLOCK = 256;
export const ATTACHMENT_PAD_BLOCK = 4096;
export const MESSAGE_HEADER_MAX = 64;       // bytes of JSON header in a message ({"l":"javascript"})
export const ATTACHMENT_HEADER_MAX = 1200;  // {"n":name,"t":mime,"s":size}: name ≤ 255 chars

export const EXPIRY_HOURS      = [1, 2, 6, 12, 24, 72, 168];
export const MAX_VIEWS_OPTIONS = [1, 2, 3, 5, 10];

// Netlify caps a function request at 6 MB. 3 MiB of file → ~4.2 MB of base64, well inside that.
export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
export const ATTACHMENT_TYPES = ["note", "paste"]; // passwords are short secrets: no files

export const TYPES = {
  note:     { label: "note",     maxChars: 5000,  readPath: "read.html" },
  password: { label: "password", maxChars: 500,   readPath: "read-encryptpass.html" },
  paste:    { label: "paste",    maxChars: 20000, readPath: "read-pastebin.html" },
};

const b64len = (bytes) => Math.ceil(bytes / 3) * 4;

// Largest base64 message ciphertext the server will accept for a type.
// Worst case is 3 UTF-8 bytes per UTF-16 unit, + outer length prefix + container header prefix + header,
// + (PAD_BLOCK - 1) padding, + 16-byte GCM tag.
export function maxCipherBase64Length(type) {
  return b64len(TYPES[type].maxChars * 3 + 4 + 4 + MESSAGE_HEADER_MAX + (PAD_BLOCK - 1) + 16);
}
export function maxAttachmentBase64Length() {
  return b64len(MAX_ATTACHMENT_BYTES + 4 + 4 + ATTACHMENT_HEADER_MAX + (ATTACHMENT_PAD_BLOCK - 1) + 16);
}
