# Fork-specific signed updates

This guide is for **weemaaan/zwo-trainer**, branch **second-power-meter**. It replaces the
upstream signing setup for this fork. It does not publish releases or supply a signing key.

## What changes

- The updater reads only
  `https://github.com/weemaaan/zwo-trainer/releases/latest/download/latest.json`.
- Its public key is independent of the upstream developer. Until your own key is configured,
  the updater is disabled. Upstream installations need a one-time manual installation of a
  reviewed build with the fork's public key; the old key cannot verify fork releases.
- Fresh installs and migrations from the upstream channel default to automatic checks OFF.
  Explicitly enabling the checkbox persists on this machine, and only checks for updates;
  installing still requires a click. Check now works without enabling automatic checks.
  Checks and installation are not offered during a ride.
- Manual Actions builds require no signing secrets. A stable tag (`vX.Y.Z`) must match the
  committed Cargo version, and tag builds require the fork's public key and both signing
  secrets. All four platform builds must succeed; the manifest must include the signed
  Windows MSI and NSIS, Linux AppImage/deb/rpm, and both macOS update bundles.
- A successful tagged run creates a **draft** release. It does not go live until you publish
  the reviewed draft as the latest stable release. Each platform's build checksums are retained.
  Do not overwrite or retag published versions. The existing manual Pages workflow remains
  available, but drafts cannot trigger a website deployment.

Tauri updater signatures authenticate update artifacts; they are not Windows Authenticode
signatures or Apple Developer ID/notarization. They do not prove a binary safe from malware.
Do not publish an update or install a flagged artifact unless the outstanding Defender
detection has been investigated and satisfactorily resolved. Leave antivirus enabled, use no
exclusions, and report suspicious files to Microsoft for analysis.

## 1. Configure your own key (once, on a trusted machine)

Windows PowerShell, from the repository root. Node is sufficient; no Rust/Cargo is required for
key generation. Use a dedicated fork key, not another app's key. Choose a strong password when
prompted, and back it up separately. Do not pass your password as an argument or paste it into chat.

```powershell
$KeyDir = Join-Path $HOME ".tauri"
New-Item -ItemType Directory -Force $KeyDir | Out-Null
$Key = Join-Path $KeyDir "zwotrainer-weemaaan.key"
if (Test-Path $Key) { throw "Key already exists. Do not overwrite it." }
npx.cmd --yes @tauri-apps/cli@2.12.4 signer generate -w "$Key"
if ($LASTEXITCODE -ne 0) { throw "Key generation failed." }
node scripts/configure-fork-updater.mjs "$Key.pub"
if ($LASTEXITCODE -ne 0) { throw "Public key configuration failed." }
node scripts/configure-fork-updater.mjs --check
```

The `.key` is private; the `.key.pub` is public. Back up the private key and password securely
(e.g. encrypted storage/password manager). Never add the private key to Git, upload it to an
untrusted service, put it in a workflow artifact, or share it with anyone. The helper validates
the public-key format and refuses to replace an already configured key. Losing the private key
means existing installations cannot verify newly signed releases.

## 2. Configure the GitHub release environment (once)

On your fork, open Settings → Environments → New environment → `release`.
Under deployment branches/tags, choose selected branches and tags. Add a **Tag** rule `v*`
and no branch rules. Restrict tag creation to trusted maintainers using repository rulesets
where supported. If supported, configure appropriate release environment protection.

Add these two **environment secrets** (not repository variables or committed files):
- `TAURI_SIGNING_PRIVATE_KEY`: complete contents of `$HOME\.tauri\zwotrainer-weemaaan.key`.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password you entered.

Only access the key on your trusted machine. Do not display it in a terminal transcript;
open it locally in a trusted editor, copy into GitHub's encrypted secret entry, and clear the
clipboard. Remove any obsolete repository-level signing secrets once the environment is set.
Review the workflow at the commit you intend to tag and protect access to the repository.
The key is never passed to branch/manual builds. Do not create a personal access token for this
procedure; manually pushing your branch and tag is sufficient.

Commit only the changed sources and `src-tauri/tauri.conf.json` containing the **public** key.

## 3. Verify a branch build first

From PowerShell:
```powershell
node --test scripts/*.test.mjs
node scripts/configure-fork-updater.mjs --check
git status --short
```

Push the reviewed changes to your fork's `second-power-meter` branch. In Actions → Build
zwoTrainer → Run workflow, choose branch `second-power-meter` and platform Windows x64 (or all).
This builds artifacts but creates no GitHub release. Review the build log, dependency audit
and artifact checksums. The updater appears in Settings → App only in a build carrying the fork
public key. It should show `weemaaan/zwo-trainer` and the checkbox should be unticked on the first
migration. With no published fork release, Check now may report no release; that is expected.

## 4. Prepare the first release, after security review

Choose the next unused stable version greater than the installed version (e.g. 1.8.2 if free).
Do not use the example if that version/tag is already present. The example assumes a clean
`second-power-meter` branch and current version 1.8.1. Confirm `git remote -v` points origin at
**your fork**, and fetch tags before choosing the version.

```powershell
git switch second-power-meter
git pull --ff-only origin second-power-meter
git fetch origin --tags
git tag --list v1.8.2
node scripts/sync-version.mjs 1.8.2
git add src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore(release): 1.8.2"
git tag -a v1.8.2 -m "Fork release 1.8.2"
git push --atomic origin second-power-meter v1.8.2
```

This tag automatically triggers the build for all four targets. The `release` environment is
used for signing. The manifest uses the fork, versioned asset URLs, and signatures. On success
the release is a **draft**, not live. Review the draft, compare checksums, scan and test artifacts,
verify the MSI route and independently investigate any security detection. Never publish a
flagged or unverified build. Once satisfied, edit the draft in GitHub Releases and publish it as
the latest stable release. An older upstream-key install requires one manual verified install
of the fork MSI (preserving the existing app identifier and data path).

## 5. End-to-end test (subsequent version)

After the first reviewed release is installed, check the following:

1. Settings → App: automatic checks initially OFF; Check now reports current version.
2. Enable automatic checks, restart, and confirm the state persisted; turn it off again if desired.
3. Create and review a new signed draft with a greater version (e.g. 1.8.3). The draft must not
   be visible to existing apps. Only publish once the new artifacts are reviewed and safe.
4. Check now in the old fork-key build. Confirm version and What's new go to the fork. Click
   Later to defer; confirm no update happens until Install is explicitly clicked.
5. Install via the update card while idle. Confirm MSI remains MSI, the version increments,
   Windows Defender remains enabled, and rider settings, history and PowerMatch diagnostics persist.
6. Verify a notification-only automatic check with the checkbox enabled; test it does not
   interrupt a ride. Validate Linux and macOS package updates on their respective platforms too.

If a signature is rejected, do not bypass verification. Check that the release was signed with
the same key whose public key is embedded in the installed app. Key rotation needs a separately
planned migration. Check the published `latest.json` platform entries if an update cannot be found.
Do not use this signed update mechanism to deliver a package that has not passed security review.

Official references: https://v2.tauri.app/plugin/updater/ and
https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments.
