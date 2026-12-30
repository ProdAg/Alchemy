# Releasing Alchemy Design System Manager (Mac)

## One-time setup

1. **Repository.** Create the public repository on GitHub. Replace `ProdAg/Alchemy` in `package.json` (`homepage`, `repository`) with its real name. The updater and the release upload use it.
2. **Public copy.** From this project folder run `node scripts/make-public-copy.mjs <empty folder>`. It copies only the source (no systems, edits, logs, notes or fixtures) and scans the copy with gitleaks. Push that folder as the new repository.
3. **License.** `LICENSE` (proprietary, source-available) is a draft: have a lawyer review it, and set the copyright holder (now Adam Gray) and the governing law (now England and Wales). Regenerate `THIRD_PARTY_NOTICES.md` with `node scripts/third-party-notices.mjs` when dependencies change.
4. **Apple Developer account** (individual or organisation). Then:
   - In Xcode or developer.apple.com create a **Developer ID Application** certificate and export it as a `.p12`.
   - Create an **app-specific password** at appleid.apple.com.
   - Add these repository secrets (Settings, Secrets and variables, Actions): `CSC_LINK` (the `.p12` as base64: `base64 -i cert.p12 | pbcopy`), `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

## Each release

1. Change `version` in `package.json`, commit, push.
2. `git tag v0.1.1 && git push --tags`.
3. The **Release** workflow builds the arm64 and Intel `.dmg` and `.zip` files, signs and notarises them when the secrets exist, and attaches them to a GitHub Release (as a draft: check it, then publish).

Without the secrets the build still works but is unsigned: Macs warn "unidentified developer", and automatic updates do not install.

## Checks before the first public release

- Open the built app on a Mac that has never run Alchemy Design System Manager (or a new user account): the start-up notes, Connect an AI, import, the Build tab.
- `npm run desktop:dir` builds an unsigned app in `dist/mac-arm64/` for a quick check.
