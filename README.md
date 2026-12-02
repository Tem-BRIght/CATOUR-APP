# CATOUR Mobile Application

CATOUR is an Ionic React and Firebase tourism application for tourists and tour guides. It supports account management, destination discovery, proximity assistance, tour-session participation, QR check-in, route navigation, notifications, reviews, and support reporting.

## Roles

- **Tourist**: discover destinations, join and track tours, scan QR codes, submit reviews, and manage favorites.
- **Tour Guide**: receive assigned sessions, manage tourist check-in, follow stops, start/end tours, and view feedback.

## Technology

- Ionic React 8
- React 19
- TypeScript
- Vite 5
- Firebase Authentication, Firestore, Storage, Messaging, and App Check
- Capacitor 8 for Android and iOS
- Leaflet and Google Maps integrations
- Firebase Cloud Functions

## Requirements

- Node.js 20 or newer
- npm
- Firebase project access
- Android Studio and JDK 21 for Android builds
- A Google Maps API key if map features are enabled

## Setup

```bash
npm install
copy .env.example .env
npm run dev
```

Populate `.env` with the Firebase web configuration and Google client IDs for the target environment. Never commit real secret credentials.

## Available Scripts

```bash
npm run dev
npm run build
npm run preview
npm run test.unit
npm run test.e2e
npm run lint
```

## Android

```bash
npm run build
npx cap sync android
cd android
gradlew.bat assembleDebug
```

The application package is `io.catour.app`. Android builds require JDK 21 and a configured `android/app/google-services.json` for Firebase services.

## Firebase

The Firebase configuration, rules, indexes, and Cloud Functions are stored in this repository.

```bash
cd functions
npm install
npm run build
cd ..
firebase deploy --only functions,firestore,storage
```

Server secrets must be configured with Firebase Functions secrets, such as:

```bash
firebase functions:secrets:set GROQ_API_KEY
```

## Demo Documentation

- `docs/tour-guide-demo-script.md`
- `docs/tour-session-data-flow.md`

## Project Handoff Checklist

1. Configure the target Firebase project and restricted API keys.
2. Configure Firebase Authentication providers and authorized domains.
3. Configure JDK 21 and Android signing credentials.
4. Verify storage and Firestore rules in the target project.
5. Run the web build and Android build.
6. Test tourist, guide, notification, QR, and offline flows.
