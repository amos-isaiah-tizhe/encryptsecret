# Changelog

## 2.0.0 — 2026-12-08
### Changed (breaking)
- **Database moved from Supabase to MongoDB Atlas.** Browsers no longer access the database; all access goes through `/api/*` (Netlify Function / self-host server). Existing Supabase notes are not migrated (they are short-lived by design).
- New encrypted payload format **v2** (versioned; type bound as AAD; padded; raw 256-bit key for link mode; PBKDF2 600k for passwords).

### Security
- Server-side rate limiting; client-supplied IPs are no longer trusted. No IP stored (HMAC keys, TTL).
- Atomic burn-after-read / view counting; `peek` never returns ciphertext; `consume` is POST-only.
- Strict CSP: no inline script/style, no third-party scripts, Supabase SDK removed; security headers generated from one source of truth.
- Service worker is network-first and never caches note URLs.
- Fixed: input sanitiser silently corrupted secrets (`<`, `>`, `…=`); removed.
- Fixed: sender IP was sent to the recipient's browser.
- Fixed: base64 helper crashed on large payloads; 2 h and 12 h expiry options were rejected on the Notes page; password trimming differed between create and read.

### Added
- View limits (1–10), sender "opened?" receipt, QR code, password generator, auto-hide and clipboard clearing on reveal, minimum lock-password length.
- Windows installer (Electron) and Android APK (Capacitor) with screenshot blocking; Download page.
- `encryptsecret` CLI, Docker self-hosting, Privacy/Terms pages, tests, CI, CodeQL, Dependabot, release workflow.
