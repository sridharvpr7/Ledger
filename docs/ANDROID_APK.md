# Android APK build

Expensa's Android wrapper is configured to load the deployed HTTPS web app at
`https://ledger-c88p.onrender.com`. This keeps the web and Android clients on
the same application/backend deployment; it is a remote-web APK wrapper, not an
offline-bundled native application.

## Build

Run the **Android APK** GitHub Actions workflow manually from the Actions tab.
It builds the web bundle, generates the Capacitor Android project, and uploads
`app-debug.apk` as a 14-day workflow artifact.

Pushing a version tag matching `v*` also starts the workflow. The current
workflow intentionally creates a debug APK for install testing only. A signed
release APK/AAB must be added only after Android signing credentials and release
keystore handling are configured securely in GitHub Actions secrets.

## Production safeguards

- The wrapper points to the existing HTTPS Render deployment.
- No Supabase database, Edge Function, secrets, or production data are changed
  by this workflow.
- This APK does not certify backend feature completeness or production security.
- Validate login, session persistence, navigation, file upload, deep links, and
  Android back-button behavior on physical devices before distribution.
