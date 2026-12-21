# EncryptSecret — GitHub Development & Official Release Workflows

**Repository:** https://github.com/amos-isaiah-tizhe/encryptsecret
**Default branch:** `main`
**Environment:** Windows PowerShell, Git, Node.js and npm
**Release tool:** `node scripts/release.mjs` (`bump`, `check`, `tag`)

---

# 1. Development workflow

Use this workflow for a feature, bug fix, documentation change, refactor or any other normal project change.

**Normal development does not publish a new application version.** Versions are changed only in the release-preparation process (Section 2).

## Step 1 — Open the project

```powershell
cd C:\Users\USER\github\encryptsecret
Get-Location
git status
```

## Step 2 — Update your local main branch

Always start from the latest `main`:

```powershell
git switch main
git pull origin main
```

## Step 3 — Create a development branch

Never work directly on `main`.

| Task              | Branch name                  |
| ----------------- | ---------------------------- |
| New feature       | `feat/password-protection`   |
| Bug fix           | `fix/encryption-error`       |
| Documentation     | `docs/update-readme`         |
| Dependency update | `chore/update-dependencies`  |
| Code improvement  | `refactor/encryption-module` |
| New tests         | `test/add-encryption-tests`  |

```powershell
git switch -c feat/describe-your-feature
git branch --show-current
```

## Step 4 — Make your changes

Edit the code, tests or documentation. Save your files.

## Step 5 — Inspect your changes

```powershell
git status
git diff
git diff --check
```

Do not continue if you see changes you did not intend to make.

## Step 6 — Run the tests

```powershell
npm test
```

Fix any failure before committing. Exit code `0` means every test passed (`$LASTEXITCODE` in PowerShell).

## Step 7 — Stage your changes

```powershell
git add .
git diff --cached
```

Check that no `.env`, keystore (`.jks`), `desktop/release/` or `desktop/app/` files are staged. To unstage something:

```powershell
git restore --staged path/to/file
```

## Step 8 — Commit

```powershell
git commit -m "feat: add password protection"
git log -1 --oneline
```

| Prefix      | Meaning                     |
| ----------- | --------------------------- |
| `feat:`     | New feature                 |
| `fix:`      | Bug fix                     |
| `docs:`     | Documentation               |
| `chore:`    | Maintenance                 |
| `refactor:` | Code restructuring          |
| `test:`     | Test changes                |
| `style:`    | Formatting or style changes |

## Step 9 — Push your branch

```powershell
git push -u origin feat/describe-your-feature
```

## Step 10 — Open a Pull Request

https://github.com/amos-isaiah-tizhe/encryptsecret/compare/main...YOUR_BRANCH?expand=1

- **Base:** `main` · **Compare:** your branch
- Explain what you changed, why, which components are affected and which tests you ran.

## Step 11 — Review GitHub Actions checks

https://github.com/amos-isaiah-tizhe/encryptsecret/actions

The Pull Request's **Checks** section must be green. If a check fails: open it, read the error, fix locally, commit and push again. The Pull Request updates itself.

## Step 12 — Merge the Pull Request

Review **Files changed**, resolve review comments, wait for the required checks, then **Merge pull request**.

## Step 13 — Synchronize local main

```powershell
git switch main
git pull origin main
git status
```

Your local `main` should match `origin/main`.

---

# 2. Preparing a release — set the version

Do this only when you are about to publish an official release.

## Step 1 — Choose the next version (Semantic Versioning)

| Type  | Example           | When                              |
| ----- | ----------------- | --------------------------------- |
| PATCH | `3.0.1` → `3.0.2` | Bug fixes and small corrections   |
| MINOR | `3.0.1` → `3.1.0` | New backward-compatible features  |
| MAJOR | `3.0.1` → `4.0.0` | Breaking changes                  |

## Step 2 — Create the release-preparation branch

```powershell
git switch main
git pull origin main
git switch -c chore/prepare-v3.0.2
```

## Step 3 — Set the version everywhere with one command

```powershell
node scripts/release.mjs bump 3.0.2
```

A version number lives in **eight** places, and they must all agree:

| File                          | What changes                                   |
| ----------------------------- | ---------------------------------------------- |
| `package.json`                | `"version"`                                    |
| `desktop/package.json`        | `"version"`                                    |
| `mobile/package.json`         | `"version"`                                    |
| `package-lock.json`           | `"version"` (twice: top level and root package) |
| `desktop/package-lock.json`   | the same two fields                            |
| `mobile/package-lock.json`    | the same two fields                            |
| `web/sw.js`                   | `const VERSION = "…"`                          |
| `CHANGELOG.md`                | a new dated `## 3.0.2 — YYYY-MM-DD` stub       |

The command changes **only the version strings** (no reformatting), validates every edit before writing any of them, refuses a malformed or older version, and is safe to run twice. Running it with the **current** version repairs lockfiles that drifted.

> Why the lockfiles matter: npm records the project's version inside each lockfile. If it is stale, the next `npm install` rewrites the file and leaves a dirty working tree, which blocks `release.mjs check`.

## Step 4 — Describe the release in `CHANGELOG.md`

`bump` inserts this stub under `# Changelog`:

```markdown
## 3.0.2 — 2026-12-20
### Changed
- TODO: describe what changed in this release.
```

Replace the `TODO` line with what actually changed, and add `### Added` / `### Fixed` / `### Security` sections as needed. Keep every older entry.

`npm test` and `release.mjs check` **refuse to pass while the TODO is still there**, so a release cannot go out with an empty changelog.

## Step 5 — Verify

```powershell
npm test
git status
git diff --stat
git diff --check
```

Confirm that:

- [ ] `npm test` passes (it fails if any version disagrees or the TODO remains).
- [ ] Exactly these **eight** files changed: `CHANGELOG.md`, `package.json`, `package-lock.json`, `desktop/package.json`, `desktop/package-lock.json`, `mobile/package.json`, `mobile/package-lock.json`, `web/sw.js`.
- [ ] Each lockfile shows only **two changed lines**.
- [ ] Previous changelog entries are intact.

---

# 3. Official release workflow

**Prepare → Validate → Commit → Push → Pull Request → Merge → Dry run → Release check → Tag → Build → Publish → Verify.**

## Step 1 — Validate

```powershell
npm test
npm audit --omit=dev --audit-level=high
```

Review anything the audit reports. Do **not** run `npm audit fix --force` blindly: it can introduce breaking upgrades.

If the release changes Electron, Capacitor or other desktop/mobile dependencies, also check the apps themselves:

```powershell
cd desktop; npm run start     # window opens, a note can be created and opened
cd ..
```

## Step 2 — Stage the eight release files

```powershell
git add CHANGELOG.md package.json package-lock.json desktop/package.json desktop/package-lock.json mobile/package.json mobile/package-lock.json web/sw.js
git status --short
git diff --cached
```

`git status --short` must show nothing else.

## Step 3 — Commit and push

```powershell
git commit -m "chore: prepare EncryptSecret v3.0.2"
git push -u origin chore/prepare-v3.0.2
```

## Step 4 — Pull Request and merge

https://github.com/amos-isaiah-tizhe/encryptsecret/compare/main...chore/prepare-v3.0.2?expand=1

Suggested title: `chore: prepare EncryptSecret v3.0.2`

```markdown
## What & why
Prepare EncryptSecret v3.0.2 for release.

### Changes
- Version set to 3.0.2 everywhere (3 package.json, 3 lockfiles, service worker) with `release.mjs bump`.
- CHANGELOG entry for 3.0.2.

### Validation
- [x] npm test
- [x] npm audit --omit=dev
- [x] Only the eight release files changed
```

Wait for the required checks, then **Merge pull request**.

**Never create the release tag before this Pull Request is merged.**

## Step 5 — Synchronize local main

```powershell
git switch main
git pull origin main
git status
```

Expected: `On branch main`, `Your branch is up to date with 'origin/main'`, `nothing to commit, working tree clean`.

## Step 6 — Dry run (recommended)

Builds both apps exactly like a release but **publishes nothing**, so problems appear before a tag exists.

1. https://github.com/amos-isaiah-tizhe/encryptsecret/actions → **Release** → **Run workflow** → branch `main` → **Run workflow**.
2. When every job is green, open the run and download the `windows` and `android` artifacts. Test the installer and the APK.

**Do it** whenever `desktop/`, `mobile/`, a dependency of either, or `.github/workflows/` changed since the last release, and before the first release of any platform. **You can skip it** for a release that only touches the website or documentation.

## Step 7 — Release readiness check

```powershell
node scripts/release.mjs check
```

It verifies that all version numbers agree (including the lockfiles), the changelog section exists and has no TODO, you are on a clean and pushed `main`, and the tag is free.

**If it fails, stop and fix what it says. Do not bypass it.**

## Step 8 — Create and push the tag

```powershell
node scripts/release.mjs tag
```

Check the version in the prompt (`Create and push tag v3.0.2? [y/N]`), type `y` and press Enter.

- Never create the tag with `git tag` yourself, and never force-push or move an existing tag.
- If the push is rejected, check **Settings → Rules** for a tag ruleset that restricts `v*` tags: https://github.com/amos-isaiah-tizhe/encryptsecret/settings/rules

## Step 9 — Monitor the Release workflow

https://github.com/amos-isaiah-tizhe/encryptsecret/actions?query=workflow%3ARelease

Open the run for your tag and wait for the test, Windows, Android and publish jobs. Some steps (such as the provenance attestation) are best-effort: read each step's status before deciding a warning is a failure.

**A pushed tag does not mean the files are published.** Wait for the `publish` job.

## Step 10 — Verify the published Release

https://github.com/amos-isaiah-tizhe/encryptsecret/releases

- [ ] Correct version and tag.
- [ ] Published (not a draft) with release notes.
- [ ] Assets: `EncryptSecret-Setup.exe`, `EncryptSecret.apk`, `SHA256SUMS.txt`.
- [ ] The download links work:
  - https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest/download/EncryptSecret-Setup.exe
  - https://github.com/amos-isaiah-tizhe/encryptsecret/releases/latest/download/EncryptSecret.apk

## Step 11 — Test the downloads

Install the `.exe` (Windows shows a SmartScreen warning because it is unsigned) and the `.apk` (allow "Install unknown apps" for your browser). Confirm each launches and can create and open a note. A green workflow is not proof that installation works.

## Step 12 — If the Release run fails

**Before anything was published**, fix the cause on `main` through a pull request, then remove the failed tag and tag again:

```powershell
git tag -d v3.0.2                    # local
git push origin --delete v3.0.2      # GitHub
git switch main; git pull origin main
node scripts/release.mjs tag
```

If only a repository **secret** was wrong, fix the secret and use **Re-run failed jobs** on the same run. No new tag is needed.

**After a Release has been published, never move or delete its tag.** People may already have the files, and the checksums and attestations point at that commit. If a published release is bad, edit its notes to say so and ship the next patch version (`bump` to `3.0.3`).

Details for each error message: `docs/RELEASING.md`.

---

# 4. Important GitHub links

| Purpose                           | GitHub link                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| Repository                        | https://github.com/amos-isaiah-tizhe/encryptsecret                                  |
| Main branch                       | https://github.com/amos-isaiah-tizhe/encryptsecret/tree/main                        |
| Pull Requests                     | https://github.com/amos-isaiah-tizhe/encryptsecret/pulls                            |
| GitHub Actions — all workflows    | https://github.com/amos-isaiah-tizhe/encryptsecret/actions                          |
| GitHub Actions — Release workflow | https://github.com/amos-isaiah-tizhe/encryptsecret/actions?query=workflow%3ARelease |
| Published Releases                | https://github.com/amos-isaiah-tizhe/encryptsecret/releases                         |
| Git Tags                          | https://github.com/amos-isaiah-tizhe/encryptsecret/tags                             |
| Rules (branch and tag protection) | https://github.com/amos-isaiah-tizhe/encryptsecret/settings/rules                   |
| Actions secrets                   | https://github.com/amos-isaiah-tizhe/encryptsecret/settings/secrets/actions         |
| Repository Settings               | https://github.com/amos-isaiah-tizhe/encryptsecret/settings                         |

---

# 5. Complete workflow checklist

## Development workflow

- [ ] Switch to `main` and pull.
- [ ] Create a development branch.
- [ ] Make the changes; inspect `git diff`.
- [ ] `npm test` passes.
- [ ] Stage, review staged changes, commit.
- [ ] Push the branch and open a Pull Request.
- [ ] Required Actions checks are green.
- [ ] Merge, then pull `main` locally.

## Preparing the release

- [ ] Choose the next version.
- [ ] Create `chore/prepare-vX.Y.Z` from an up-to-date `main`.
- [ ] `node scripts/release.mjs bump X.Y.Z`
- [ ] Replace the `TODO` in `CHANGELOG.md`.
- [ ] `npm test` passes.
- [ ] Exactly the eight release files changed.

## Official release

- [ ] `npm audit --omit=dev --audit-level=high` reviewed.
- [ ] Commit, push, Pull Request, required checks green, merge.
- [ ] Pull `main`; the working tree is clean.
- [ ] Dry run of the Release workflow (when build tooling changed).
- [ ] `node scripts/release.mjs check` passes.
- [ ] `node scripts/release.mjs tag` and confirm the version.
- [ ] Release workflow is fully green, including `publish`.
- [ ] Release is published with all three assets.
- [ ] Download links work; installers tested.

---

# 6. The rule to remember

**Everyday development:**

`Update main → Create branch → Code → Test → Commit → Push → Pull Request → Review → Merge`

**An official release:**

`Create release branch → bump → Edit changelog → Test → Commit (8 files) → Push → Pull Request → Merge → Dry run → check → tag → Build → Publish → Verify`

Merging code into `main` and publishing a release are two separate steps. A tag only starts the build: the release exists when the Releases page lists the three files.
