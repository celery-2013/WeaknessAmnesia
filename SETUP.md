# Setup

## 1. Install

```bash
git clone <your fork or this repo>
cd workout-tracker
npm install
```

`.npmrc` sets `legacy-peer-deps=true`, which some React Native packages need.

## 2. Check the data layer (no phone needed)

```bash
npm run build-seed     # rebuild assets/seed/ from data/ (validates translations)
npm test               # all test suites
npm run seed           # optional: a laptop database at data/workout-tracker.db
npm run test-run       # optional: demo run, writes data/full-backup.json and data/workouts.csv
```

The scripts use sql.js (SQLite compiled to WebAssembly) and never touch a phone.

## 3. Run the app

The app uses native modules (SQLite, notifications, localization), so it needs a
development build or a release build. Expo Go won't work.

**Release APK in the cloud (simplest):**

```bash
npm install -g eas-cli
eas login
eas init                                   # first time: links the project to your Expo account
                                           # (in a fork: first delete extra.eas.projectId from app.json)
eas build -p android --profile preview     # → link/QR to download the APK
```

Install the APK on the phone (allow "install unknown apps" if Android asks).

**Development build on a connected device or emulator:**

```bash
npx expo run:android
```

**Web (development only):**

```bash
npx expo start --web
```

## 4. First launch

On first launch the app creates its database and installs the exercise catalog
in the phone's language (English, Spanish or Portuguese; changeable in
Settings › Language). When a later version ships catalog updates, they are
applied automatically without touching existing workouts.

## 5. Bringing your data

Settings › Your data:

- **Restore from backup (JSON or CSV)**: a backup or sets CSV exported from this app. Restoring twice is safe; nothing is duplicated.
- **Import from StrengthLog (CSV)**: the file from StrengthLog's data export.
