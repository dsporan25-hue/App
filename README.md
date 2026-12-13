# Milk Khata — Dairy Accounting & Group Management

**Studio:** Poran Studio  
**Application ID:** `com.poranstudio.milkkhata`  
**Platforms:** Android (Capacitor 8) & Responsive Web  
**Currency & Timezone:** Bangladeshi Taka (`BDT` / `৳`) · `Asia/Dhaka`  

Milk Khata is a multi-group dairy sales, payment, and customer ledger accounting system built with React, TypeScript, Tailwind CSS, Firebase Authentication (Google Sign-In), Cloud Firestore (with persistent offline support and queued transaction synchronization), and Capacitor Android.

---

## Core Features

- **Google Authentication & Profiles**: Firebase Google Sign-In, mandatory display name, optional phone number, persistent session, and profile editing.
- **Multi-Group Isolation**: Independent dairy groups with separate customers, milk prices, members, holidays, transactions, payments, and audit logs.
- **PIN-Based Joining & RBAC**: Admin-generated, SHA-256 hashed joining PINs with expiry, usage limits, revocation, optional manual approval, and per-member Firestore Security Rules enforcement.
- **Random Member-Ordered Transaction IDs**: Cryptographically random numeric IDs (`1–9` leading digit, never `0`), allocated atomically with `transactionIdRegistry` collision prevention and never reused (even after cancellation):
  - Admin (`#0`): 4–5 digits
  - Member 1 (`#1`): 5–6 digits
  - Member 2 (`#2`): 6–7 digits
  - Member N (`#N`): `4+N` to `5+N` digits (capped at 12, configurable per member for future entries).
- **Dairy Accounting & BDT Ledgers**: Locked historical unit prices, partial payments, advance credit tracking, customer ledger summaries, and audit-safe date editing or cancellation.
- **Bangladesh Calendar & Bengali Unicode**: Customer names and notes in English and বাংলা (`Noto Sans Bengali`), automatic Bangla weekdays (`রবিবার`–`শনিবার`), Friday (`শুক্রবার`) & Saturday (`শনিবার`) red holiday indicators, and configurable Bangladesh official/custom holidays.
- **Offline Queue & Auto-Sync**: Queues milk entries and payments while offline (`localTempId` + `idempotencyKey`), syncs automatically upon reconnection, and deduplicates via Firestore `idempotencyRecords`.
- **Financial Reports**: 8 report types exportable to PDF (`jspdf` + `jspdf-autotable`) and UTF-8 BOM CSV with native Android Share support.

---

## Project Setup

### 1. Install & Run Web App

```bash
npm install
npm run lint
npm run lint:rules
npm test
npm run build
npm run dev
```

### 2. Firebase Configuration

- Provisioned web config lives in `firebase-applet-config.json` (see `firebase-applet-config.template.json` for deploying to a separate Firebase project).
- Security rules live in `firestore.rules` and schema definitions in `firebase-blueprint.json`.
- **Firebase Console steps for Android & Google Sign-In**:
  1. Enable **Google** provider under **Firebase Authentication → Sign-in method**.
  2. Add your authorized web domain(s) under **Authentication → Settings → Authorized domains**.
  3. For native Android packaging, register Android app `com.poranstudio.milkkhata` in Firebase Console, add your Debug & Release SHA-1/SHA-256 fingerprints, and download `google-services.json` into `android/app/google-services.json` (or store base64 in GitHub Secret `GOOGLE_SERVICES_JSON_BASE64`).

---

## Automated Android APK & AAB Builds (GitHub Actions)

Workflow file: `.github/workflows/build-android.yml`

### Required / Optional GitHub Repository Secrets

Go to **GitHub Repository → Settings → Secrets and variables → Actions** and add:

| Secret | Required? | Purpose |
| --- | --- | --- |
| `KEYSTORE_BASE64` | For signed Release APK/AAB | Base64 string of your `.jks` upload keystore (`base64 -w 0 release.jks`) |
| `KEYSTORE_PASSWORD` | With `KEYSTORE_BASE64` | Keystore password |
| `KEY_ALIAS` | With `KEYSTORE_BASE64` | Signing key alias |
| `KEY_PASSWORD` | With `KEYSTORE_BASE64` | Signing key password |
| `GOOGLE_SERVICES_JSON_BASE64` | Optional | Base64 of `android/app/google-services.json` |
| `FIREBASE_APPLET_CONFIG_JSON` | Optional | Override `firebase-applet-config.json` during CI build |

> If signing secrets are omitted, the workflow still builds a **Debug APK** and an **unsigned Release APK & AAB**.

### Generate a Release Keystore (Locally or Termux)

```bash
keytool -genkey -v -keystore release-keystore.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias milk-khata-key
base64 -w 0 release-keystore.jks
```

### Build Outputs & Artifacts

Each workflow run uploads 3 downloadable artifacts:
- `milk-khata-debug-apk` → `android/app/build/outputs/apk/debug/app-debug.apk`
- `milk-khata-release-apk` → `android/app/build/outputs/apk/release/*.apk`
- `milk-khata-release-aab` → `android/app/build/outputs/bundle/release/*.aab`

Pushing a version tag (e.g. `git tag v1.0.0 && git push origin v1.0.0`) or running **Actions → Build Milk Khata Android APK & AAB → Run workflow (`create_release: true`)** automatically attaches the APK and AAB files to a **GitHub Release**.

---

## Local Android Build (Requires JDK 21 & Android SDK 36)

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
./gradlew assembleRelease
./gradlew bundleRelease
```

---

## Push This Repository to GitHub

```bash
git init
git add .
git commit -m "Build Milk Khata dairy accounting & Android Capacitor project"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```
