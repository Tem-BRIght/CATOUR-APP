// src/firebase.ts

import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getFunctions, Functions } from 'firebase/functions';
import { getMessaging, isSupported, Messaging } from 'firebase/messaging';
import { getAuth, Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  Firestore,
} from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL:       import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

const existingApps = getApps();
const appWasAlreadyInitialized = existingApps.length > 0;
const app: FirebaseApp = appWasAlreadyInitialized ? getApp() : initializeApp(firebaseConfig);

export function getAuthActionCodeSettings(path = '/login') {
  const origin = typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'http://localhost:5173';

  return {
    url: `${origin}${path}`,
    handleCodeInApp: true,
  };
}

export const auth:      Auth            = getAuth(app);
// Let Firestore select the fastest supported transport and serve repeat reads
// from IndexedDB while the server refreshes the data in the background.
export const firestore: Firestore       = appWasAlreadyInitialized
  ? getFirestore(app)
  : initializeFirestore(app, {
      experimentalForceLongPolling: true,
      localCache: persistentLocalCache(),
    });
export const storage:   FirebaseStorage = getStorage(app);

export const functions: Functions = getFunctions(app, 'us-central1');

// Initialize App Check (non-blocking — failures are logged but don't crash the app)
import('./services/appCheck').then(({ initAppCheck }) => initAppCheck(app)).catch(() => {});

export const messagingPromise: Promise<Messaging | null> = (async () => {
  try {
    const supported = await isSupported();
    return supported ? getMessaging(app) : null;
  } catch {
    return null;
  }
})();

export default app;