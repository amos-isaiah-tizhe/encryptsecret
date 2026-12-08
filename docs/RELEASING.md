# Releasing

A GitHub Release is what makes the **Releases** box appear in the repository sidebar. Pushing a version tag does it automatically.

## One-time setup
1. **Android signing key** (keep it forever — losing it means users can't update in place):
   ```bash
   keytool -genkeypair -v -keystore release.jks -alias encryptsecret -keyalg RSA -keysize 4096 -validity 10000
   base64 -w0 release.jks     # macOS: base64 -i release.jks
   ```
   Back up `release.jks` offline (password manager / encrypted drive). **Never commit it** (`.gitignore` blocks `*.jks`).
2. **Repository → Settings → Secrets and variables → Actions**, add:
   `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
3. *(Optional)* Windows code signing: add `WIN_CSC_LINK` (base64 `.pfx`) and `WIN_CSC_KEY_PASSWORD`. Unsigned installers work but trigger SmartScreen warnings until reputation builds. Free signing for open-source projects is offered by the SignPath Foundation (apply and check current eligibility), and Azure-based and commercial certificates also work with electron-builder.
4. Run `npm install` once in the repo root, `desktop/` and `mobile/` and **commit the generated `package-lock.json` files** so builds are reproducible.
5. Settings → Code security: enable Dependabot alerts, secret scanning, and branch protection on `main` (require CI).

## Cutting a release
1. Bump the version in `package.json`, `desktop/package.json`, `mobile/package.json` **and** `web/sw.js` (`VERSION`), update `CHANGELOG.md`.
2. `npm test`, commit, then:
   ```bash
   git tag v2.0.1 && git push origin main --tags
   ```
3. The **Release** workflow tests, builds `EncryptSecret-Setup.exe` and a signed `EncryptSecret.apk`, writes `SHA256SUMS.txt`, creates build-provenance attestations and publishes the release.
4. The website's Download page and README buttons use `releases/latest/download/<file>`, so they update automatically. File names are intentionally version-free.

## Verifying a download
`sha256sum -c SHA256SUMS.txt` (or `Get-FileHash` on Windows), and `gh attestation verify <file> --repo amosisaiahtizhe/encryptsecret`.

## Known first-run caveats
The desktop and Android build steps were written but could **not** be executed in the environment where this project was refactored (no Windows runner, Android SDK, or network). Expect to fix small things on the first CI run (action versions, Gradle/Capacitor version drift). Run them locally once first:
- Windows: `cd desktop && npm install && npm run start` (dev) / `npm run dist`
- Android: see the `android` job in `.github/workflows/release.yml` — the same commands work locally with Android Studio/SDK + JDK 21.

## iOS
There's no direct-install equivalent of an APK. iPhone/iPad users use "Add to Home Screen" (the site shows a tip). A real App Store app needs a paid Apple Developer account.
