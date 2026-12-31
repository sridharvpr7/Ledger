# Expensa Android release signing

This repository intentionally does not contain an Android signing keystore or signing passwords. The signed release workflow reads them only from GitHub Actions repository secrets and writes the decoded keystore under the ephemeral runner's `$RUNNER_TEMP`.

## Required GitHub Actions secrets

Configure these in the repository's **Settings → Secrets and variables → Actions → New repository secret**:

- `ANDROID_KEYSTORE_BASE64`: Base64 encoding of the release keystore bytes.
- `ANDROID_KEYSTORE_PASSWORD`: Keystore password.
- `ANDROID_KEY_ALIAS`: Release key alias.
- `ANDROID_KEY_PASSWORD`: Key password.

Never commit the keystore, passwords, base64 payload, or a `keystore.properties` file. Never paste them into ChatGPT, issues, pull requests, logs, or screenshots. Keep an encrypted offline backup of the keystore and document who controls it; losing the keystore can prevent compatible future APK updates.

## Create or use the release keystore

If a release keystore already exists, use that same keystore for every v1.0.0-compatible update. Do not generate a replacement if an existing production signing identity may already have been used.

If no release signing identity exists, create one locally with the current Android Studio/JDK `keytool` workflow. Store the original keystore in an encrypted offline backup before configuring GitHub secrets. Do not share the private key or passwords.

For PowerShell, create the base64 secret value locally without committing the output:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\secure\expensa-release.keystore")) | Set-Clipboard
```

Paste that value directly into the GitHub secret named `ANDROID_KEYSTORE_BASE64`. Configure the three password/alias secrets separately. Clear the clipboard after saving.

## Build and verification

Run **Actions → Android Signed Release APK → Run workflow** on the approved source branch/commit after all four secrets are configured. A `v*` tag also triggers a signed build, but this workflow does not publish a GitHub Release or deploy the Web app.

The workflow uses the exact matching Capacitor `7.6.11` versions for `@capacitor/core`, `@capacitor/android`, and `@capacitor/cli` (rather than floating major-only ranges).

The workflow:
1. Builds the production web bundle and generates/syncs the Capacitor Android project.
2. Configures Gradle signing from runner environment variables.
3. Builds `assembleRelease`.
4. Verifies the APK signature with `apksigner`.
5. Verifies application ID `com.expensa.app`.
6. Publishes the APK and SHA-256 checksum as a workflow artifact.

A successful workflow is not a physical-device test or final publication approval. Install the exact artifact on a physical Android device, verify login, uploads, offline behavior, app upgrade, and shared account synchronization before release.
