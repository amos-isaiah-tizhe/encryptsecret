# Contributing

Thanks for helping! Small, focused pull requests are easiest to review.

```bash
npm install
npm run dev      # in-memory store, http://localhost:8899
npm test         # unit + API + CLI integration (no database needed)
./tests/e2e/run.sh   # optional browser tests (pip install playwright && playwright install chromium)
```

## Ground rules
- **Never weaken the security posture**: no inline scripts/styles, no new third-party script hosts, no logging of request bodies or IPs, render user data with `textContent` only.
- Header, drawer, footer and icons are shared partials in `src/partials/`: edit them there, then run `node scripts/sync-partials.mjs` (a test checks every page). To add an icon, add `"name": "<inner svg, 24×24 stroke style>"` to `src/partials/icons.json` and run the sync: the sprite is generated from that file.
- Never add a third-party host (CDN, fonts, analytics): the CSP is `'self'`-only and tests enforce it.
- Crypto changes need tests in `tests/crypto.test.mjs` and a note in CHANGELOG.md. The payload `v` field must change if the format changes.
- If you change `server/lib/security-headers.mjs`, run `node scripts/gen-headers.mjs` (a test checks `web/_headers` is in sync).
- Bump the version in `package.json`, `desktop/package.json`, `mobile/package.json` **and** `web/sw.js` together for releases (a test checks `sw.js`).
- Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).
