// src/services/errorReporting.ts
// Lightweight error reporting to Firestore.
// This provides visibility into client-side errors while a full Crashlytics
// integration is prepared for native builds.

import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { firestore } from '../firebase';

export interface ErrorReport {
  message: string;
  stack?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  component?: string;
  uid?: string;
  url?: string;
  userAgent?: string;
}

let _uid: string | null = null;

function isExternalPerformanceError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const stack = error instanceof Error ? error.stack ?? '' : '';
  return message.includes("Cannot read properties of undefined (reading 'startTime')")
    && (stack.includes('reportAllChanges') || stack.includes('web-vitals'));
}

/** Set the current user ID for error reports (call after auth). */
export function setErrorReportingUser(uid: string | null) {
  _uid = uid;
}

/**
 * Report a caught error to Firestore.
 * Non-blocking — failures are silently ignored.
 */
export async function reportError(
  error: unknown,
  context?: { component?: string; extra?: Record<string, unknown> },
): Promise<void> {
  if (isExternalPerformanceError(error)) return;

  try {
    const errObj = error instanceof Error ? error : new Error(String(error));
    const report: ErrorReport = {
      message: errObj.message,
      stack: errObj.stack,
      component: context?.component,
      uid: _uid ?? undefined,
      url: window.location.href,
      userAgent: navigator.userAgent,
    };

    await addDoc(collection(firestore, 'errorReports'), {
      ...report,
      ...context?.extra,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Best-effort — don't crash the app if reporting fails
  }
}

/**
 * Install global error handlers.
 * Call once from main.tsx or App.tsx.
 */
export function installGlobalErrorHandlers() {
  window.addEventListener('unhandledrejection', (event) => {
    if (isExternalPerformanceError(event.reason)) {
      event.preventDefault();
      return;
    }
    console.error('[unhandledrejection]', event.reason);
    reportError(event.reason, { component: 'unhandledrejection' });
  });

  window.addEventListener('error', (event) => {
    if (event.message.includes("Cannot read properties of undefined (reading 'startTime')")) {
      event.preventDefault();
      return;
    }
    console.error('[globalError]', event.message, event.filename, event.lineno);
    reportError(new Error(event.message), {
      component: 'globalError',
      extra: { filename: event.filename, lineno: event.lineno, colno: event.colno },
    });
  });
}
