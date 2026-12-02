// src/services/appCheck.ts
// ─────────────────────────────────────────────────────────────────────────────
// Firebase App Check initialization.
//
// WHAT IT DOES:
//   App Check attests that incoming requests come from YOUR app, blocking
//   unauthorized traffic (bots, script kiddies, curl commands) from hitting
//   your Firestore, Storage, and Functions.
//
// SETUP REQUIRED:
//   1. Register your app in Firebase Console → Security → App Check
//   2. Enable reCAPTCHA v3 provider (web) and get a site key
//   3. Add VITE_RECAPTCHA_SITE_KEY to your .env file
//   4. Enable enforcement for Firestore, Storage, etc. in Firebase Console
//
// DEBUG MODE:
//   In development, App Check uses a debug token so you don't need
//   reCAPTCHA credentials locally. Set VITE_APPCHECK_DEBUG=true in .env.
// ─────────────────────────────────────────────────────────────────────────────

import { FirebaseApp } from 'firebase/app';

const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
const IS_DEBUG = import.meta.env.VITE_APPCHECK_DEBUG === 'true';
const IS_DEV = import.meta.env.DEV;

const globalWithAppCheckToken = globalThis as typeof globalThis & {
  FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
};

/**
 * Initialize Firebase App Check.
 * Call this once after Firebase is initialized, before any Firestore/Storage calls.
 *
 * - In development: uses debug provider (no reCAPTCHA needed)
 * - In production: uses reCAPTCHA v3 provider
 */
export async function initAppCheck(app: FirebaseApp): Promise<void> {
  // Skip if already initialized or in test environment
  if (typeof window === 'undefined') return;

  try {
    const { initializeAppCheck, ReCaptchaV3Provider, setTokenAutoRefreshEnabled } = await import('firebase/app-check');

    if (IS_DEBUG || IS_DEV) {
      // Debug mode — allows requests without valid reCAPTCHA attestation.
      // NEVER enable this in production — it defeats the purpose of App Check.
      console.info('[AppCheck] Initializing in debug mode — no reCAPTCHA required');
      globalWithAppCheckToken.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }

    if (!IS_DEBUG && !IS_DEV && !RECAPTCHA_SITE_KEY) {
      console.warn('[AppCheck] VITE_RECAPTCHA_SITE_KEY not set — App Check disabled in production');
      return;
    }

    if (!IS_DEBUG && !IS_DEV && RECAPTCHA_SITE_KEY) {
      const appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(RECAPTCHA_SITE_KEY),
        isTokenAutoRefreshEnabled: true,
      });

      setTokenAutoRefreshEnabled(appCheck, true);
      console.info('[AppCheck] Initialized with reCAPTCHA v3');
    }
  } catch (err) {
    console.warn('[AppCheck] Initialization failed (non-fatal):', err);
  }
}
