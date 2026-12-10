# Threat model

## Assets
The plaintext of a secret, and (to a lesser degree) who sent it, to whom, and when.

## Design
- **Encryption** (client-side, `web/assets/js/crypto.js`): AES-256-GCM. Link-key mode uses a random 256-bit key held only in the URL fragment. Password mode uses PBKDF2-HMAC-SHA256 (600k iterations, stored in the payload). The note type is bound as AAD; plaintext is padded to 256-byte buckets.
- **Server** (`server/`): stores ciphertext + metadata only. Never sees keys or plaintext. No IP addresses are stored; rate-limit keys are `HMAC(secret, IP)` in short-lived TTL documents.
- **Burn**: `consume` is a single atomic MongoDB `findOneAndUpdate` (view counter), so concurrent readers can't both get the last view. `peek` returns metadata only; `consume` is POST-only so link-preview bots can't burn a note.

## What it protects against
| Threat | Mitigation |
|---|---|
| Database breach / curious operator | Only ciphertext is stored; keys are in the fragment or derived from a password |
| Network observer | TLS; fragment never sent |
| Second reader / replay of the link | Atomic view counting; deletion on last view; TTL cleanup |
| Link scanners and previews | They can't run the JS; `consume` needs POST |
| Casual tampering | GCM authentication; strict server-side validation (unknown fields rejected) |
| XSS | CSP `script-src 'self'`, no inline script/style, no third-party scripts, all output via `textContent` |
| API abuse | Server-side per-IP (/64 for IPv6) rate limits; payload and field size caps |

## What it does NOT protect against
- **A malicious or compromised server serving altered JavaScript** (the classic web-E2EE limit). Mitigation: the Windows/Android apps ship the code inside the signed package; verify checksums/attestations; or self-host.
- **Whoever has the link** (and password): they can read it. Share links over a channel you trust; send passwords over a *different* channel.
- **Messaging apps that store or scan links** may retain the full URL including the key.
- **Weak lock passwords**: the ciphertext is downloadable once consumed, so an attacker with the link can try passwords offline. PBKDF2 slows this but doesn't stop it. Use the generator.
- **A compromised device**, keyloggers, screen capture (the apps block screenshots; browsers can't).
- **Metadata**: the host sees request timing and IPs in its own logs; note sizes are bucketed, not hidden.
- Sender receipts reveal to the sender *that* and *when* a link was opened, nothing more.

## Attachments
- A file is encrypted in the browser with the **same key as the message**, as a separate AES-GCM blob (own IV; role bound as AAD so it can't be swapped with the message). Name, MIME type and exact size are inside the ciphertext and the plaintext is padded to 4 KiB buckets: the server learns only a coarse size.
- It is stored in the same document as the note, so it **burns with it** (atomic consume, TTL).
- **We cannot scan files** (we never see them). The recipient is warned; downloads are always `application/octet-stream` (never rendered or executed in our origin) and names are sanitised against path tricks, Windows reserved names and right-to-left-override spoofing. Opening a malicious file is the recipient's risk.
- Files make abuse cheaper, so they have a stricter limit (`RATE_LIMIT_ATTACH_PER_HOUR`, default 10 per client) and a hard 3 MB cap.

## Syntax highlighting
The language is stored inside the ciphertext (the server never learns it). Highlighting runs in the recipient's browser with a small built-in lexer and builds DOM with `textContent` only, so pasted markup is shown, never interpreted. Input over 300,000 characters is not tokenised.

## Third-party requests
None. Fonts (Inter, JetBrains Mono) and icons are served from the same origin, the CSP allows only `'self'`, and a test fails if any page or stylesheet references an external host. (The host, Netlify, still sees connection metadata in its own logs.)
