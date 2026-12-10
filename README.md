<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/assets/brand/logo-dark.svg">
  <img alt="EncryptSecret" src="web/assets/brand/logo-light.svg" height="72">
</picture>

**End-to-end encrypted secrets that vanish after reading.**
Notes · files · passwords · syntax-highlighted pastes — in the browser, on Windows, on Android, or from the command line.

[![Release](https://img.shields.io/github/v/release/amosisaiahtizhe/encryptsecret?display_name=tag)](https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest)
[![CI](https://github.com/amos-isaiah-tizhe/encryptsecret/actions/workflows/ci.yml/badge.svg)](https://github.com/amos-isaiah-tizhe/encryptsecret/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Use it](https://encryptsecret.onexportalhq.com)** ·
**[Download for Windows](https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest/download/EncryptSecret-Setup.exe)** ·
**[Download for Android](https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest/download/EncryptSecret.apk)**

</div>

## How it works

1. Your message is encrypted **in your device** with AES-256-GCM (Web Crypto). The server only ever stores ciphertext.
2. The key lives in the link's `#fragment` (browsers never send it to servers) — or is derived from a lock password (PBKDF2-SHA256, 600k iterations) that never leaves your device.
3. When the recipient opens the link, the server hands over the ciphertext **atomically** and burns it (or counts down a view limit).
4. Expired or fully-read notes are deleted; MongoDB's TTL index sweeps anything left over.

Read [THREAT_MODEL.md](THREAT_MODEL.md) for exactly what is and isn't protected.

## Features

|                |                                                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tools**      | EncryptNote (text **+ one encrypted file, up to 3 MB**), EncryptPass (passwords, built-in generator), Private Pastebin (up to 20,000 chars, **syntax highlighting for 16 languages**)                                                                                                 |
| **Control**    | Expiry 1 h–7 days · view limit 1–10 · optional lock password · sender "opened?" receipt · QR code for the link                                                                                                                                                                        |
| **Hardening**  | Atomic burn-after-read · server-side rate limits · no IP stored · **no third-party requests** (self-hosted fonts and icons) · strict CSP (no inline script/style) · padded ciphertext · file/paste metadata encrypted · auto-hide + clipboard clear · screenshot blocking in the apps |
| **Everywhere** | Responsive website/PWA (mobile slide-in menu) · Windows installer · Android APK · `encryptsecret` CLI · self-host with Docker                                                                                                                                                         |

## Architecture

```
Browser / Electron / Capacitor ──► /api/*  (Netlify Function or self-host Node server)
        crypto.js (all encryption)              │  rate limits · validation · atomic consume
                                                ▼
                                         MongoDB Atlas  (notes · receipts · rate_limits, TTL indexes)
```

Browsers never talk to the database. (MongoDB's Atlas Data API reached end-of-life on 30 Sept 2025, so a server function is the supported route anyway.)

```
web/        static site + shared browser modules (crypto.js, highlight.js, qr.js, …)
src/        shared page partials (header, drawer, footer, icon sprite) → stamped into web/*.html
server/     API handler, Mongo + in-memory stores, self-host server
netlify/    Netlify Function entry point
desktop/    Electron app (Windows installer)      mobile/   Capacitor app (Android APK)
cli/        command-line client                   scripts/  build + verification helpers
tests/      node:test suite + Playwright e2e
```

## Quick start (no database needed)

```bash
git clone https://github.com/amos-isaiah-tizhe/encryptsecret && cd encryptsecret
npm install
npm run dev          # http://localhost:8899  — uses an in-memory store
npm test
```

## Deploy

Step-by-step for **MongoDB Atlas + Netlify**: [docs/DEPLOY.md](docs/DEPLOY.md).

### Self-hosting
```bash
cp .env.example .env     # set IP_HASH_SECRET, MONGO_ROOT_PASSWORD, MONGO_PASSWORD
docker compose up -d     # put a TLS reverse proxy (Caddy/nginx) in front
```

## Editing the site

Pages are plain static HTML. The header, mobile drawer, footer and icon sprite are shared partials in `src/partials/`; after editing one run `node scripts/sync-partials.mjs` (a test fails if any page is out of sync). Page heroes live in `scripts/gen-heroes.py`; fonts are rebuilt with `scripts/build-fonts.py`; logo/icons with `scripts/build-brand.py`.

## CLI

```bash
echo "db password" | node cli/encryptsecret.mjs send --expires 24 --server https://your-site
node cli/encryptsecret.mjs send --file ./report.pdf "see attached"          # attach a file (≤ 3 MB)
node cli/encryptsecret.mjs send --type paste --lang python < script.py       # highlighted paste
node cli/encryptsecret.mjs read "https://…/read.html?id=…#key" --out ./inbox  # saves any attachment, never overwrites
```
Links created by the CLI and the website are interchangeable (same crypto module).

## Releases

Tag `vX.Y.Z` → GitHub Actions builds the Windows installer and signed APK and publishes them under **Releases**. See [docs/RELEASING.md](docs/RELEASING.md).

## Security

Found a vulnerability? Please follow [SECURITY.md](SECURITY.md) — don't open a public issue.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [MIT](LICENSE). Built by [Amos Isaiah Tizhe](https://founder.onexportalhq.com/) · OneXportal.
