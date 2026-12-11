# Releasing

A **GitHub Release** is what fills the "Releases" box in the repository sidebar and makes these links work:

- `https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest/download/EncryptSecret-Setup.exe`
- `https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest/download/EncryptSecret.apk`

A *tag* alone is **not** a release. Those links return **404 until the Release workflow has finished and published**
both files, because GitHub's `/releases/latest/download/…` only serves files attached to a published Release.

## The short version

```powershell
# 1. (optional but recommended) dry run: build both apps without releasing anything
#    GitHub → Actions → Release → "Run workflow" → branch: main. Download the artifacts from the run page and test them.

# 2. release: the tag is derived from package.json, so it can never mismatch
node scripts/release.mjs check      # verifies versions, CHANGELOG, clean + pushed main, free tag
node scripts/release.mjs tag        # asks, then creates and pushes v<version>

# 3. watch it: Actions → Release (10–20 min). When green, the Release appears with 3 files.
```

## One-time setup

### Android signing key (keep it forever; losing it means users can't update in place)

Create it **outside the repository folder** (`.gitignore` also blocks `*.jks`, but don't rely on that):

```powershell
mkdir C:\keys
keytool -genkeypair -v -keystore C:\keys\release.jks -alias encryptsecret -keyalg RSA -keysize 4096 -validity 10000
```
Back it up offline (password manager / encrypted drive) together with both passwords and the alias.

Turn it into one base64 line and copy it (Windows PowerShell):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\keys\release.jks")) | Set-Clipboard
```
(macOS/Linux: `base64 -w0 release.jks`.)

### GitHub secrets
Repository → Settings → Secrets and variables → Actions → *New repository secret*:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_B64` | the base64 line from above |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password you typed in `keytool` |
| `ANDROID_KEY_ALIAS` | `encryptsecret` (or what you passed to `-alias`) |
| `ANDROID_KEY_PASSWORD` | the key password (same as the keystore password if you pressed Enter) |

The workflow checks these **first** and stops with a specific message if something is off, before the 10-minute build.

### Windows code signing: optional
Without a certificate the installer still works, but Windows SmartScreen shows "Windows protected your PC" until the file builds reputation; users click **More info → Run anyway**. To remove the warning later, get a code-signing certificate (the SignPath Foundation offers free signing for open-source projects, so apply and check current eligibility; commercial certificates also work), then add secrets `WIN_CSC_LINK` (base64 `.pfx`) and `WIN_CSC_KEY_PASSWORD`. No workflow change is needed: it signs automatically when the secrets exist.

### Repository settings
Run `npm install` once in the repo root, `desktop/` and `mobile/` and commit the lockfiles. Enable Dependabot alerts, secret scanning and branch protection on `main` (require CI).

## Cutting a release, step by step

1. Bump the version **everywhere** (`package.json`, `desktop/package.json`, `mobile/package.json`, `VERSION` in `web/sw.js`) and add a `## X.Y.Z` section to `CHANGELOG.md`. Tests and `release.mjs check` fail if any of these disagree.
2. Commit, merge to `main`, `git pull`.
3. `node scripts/release.mjs tag`.
4. The workflow runs `npm test`, builds `EncryptSecret-Setup.exe` (Windows runner) and a signed `EncryptSecret.apk` (Linux runner), writes `SHA256SUMS.txt`, attests provenance (best-effort) and publishes the Release. **All three files or nothing**: it never publishes a half-release.

Verify a download: `sha256sum -c SHA256SUMS.txt` (Windows: `Get-FileHash <file> -Algorithm SHA256`), and `gh attestation verify <file> --repo amos-isaiah-tizhe/encryptsecret`.

## If something goes wrong

| What you see | Cause | Fix |
|---|---|---|
| **404** on the `…/releases/latest/download/…` links; Releases page says "There aren't any releases here" | Only a tag exists, or the Release run failed. | Open **Actions → Release**; fix the red step below; see "Re-releasing". |
| Run turns red after ~9 s with *"Tag does not match package.json"* | You pushed a tag that isn't `v<package.json version>` (e.g. `v2.0.1` while the version is `3.0.0`). | Don't type tags by hand: use `node scripts/release.mjs tag`. Delete the wrong tag (below). |
| *"The secret behind … is empty or not set"* | A secret name is misspelled or missing. | Names are case-sensitive: see the table above. |
| *"Keystore secret is not valid base64"* | The secret wasn't created from the keystore file. | Re-create it with the PowerShell command above. |
| *"Keystore check failed"* | Wrong keystore password or alias. | Compare with what you passed to `keytool`; `keytool -list -keystore C:\keys\release.jks` tests it locally. |
| Android/Windows job fails later | A build problem. | Open the failed step's log. The run also attaches `android-debug` / `windows-debug` artifacts with reports. |
| Windows warns "Windows protected your PC" | Unsigned installer (see above). | Expected until you add a certificate. |
| Android says "install blocked" | "Install unknown apps" is off for your browser. | Settings → Apps → *your browser* → Install unknown apps → allow. Play Protect may ask to scan: that's normal for apps outside the Play Store. |

### Re-releasing after a failure
A re-run of a failed workflow uses the **same commit**, so fix the problem on `main` first. Then remove the old tag and tag again:

```powershell
git tag -d v2.0.1                       # local   (use the tag you pushed)
git push origin --delete v2.0.1         # GitHub
git checkout main; git pull
node scripts/release.mjs tag            # creates v<version> on the fixed commit
```
(If only a *secret* was wrong, fix the secret and use **Re-run failed jobs** on the same run: no new tag needed.)

## Building locally on Windows

- **`electron failed to install correctly`**: newer npm blocks install scripts. Run `npm install-scripts approve electron` (npm's own suggestion), or run the script directly: `node node_modules/electron/install.js`.
- **`Cannot create symbolic link: A required privilege is not held`** during `npm run dist`: Windows needs permission to create symlinks while electron-builder unpacks its tools. Turn on **Settings → For developers → Developer Mode**, or run the terminal as Administrator, then delete `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign` and retry. (GitHub's Windows runners don't have this problem.)
- Dev run: `cd desktop; npm install; npm run start`. Installer: `npm run dist` → `desktop\release\EncryptSecret-Setup.exe`.

## iOS
No direct-install equivalent of an APK. iPhone/iPad users use "Add to Home Screen". A real App Store app needs a paid Apple Developer account.
