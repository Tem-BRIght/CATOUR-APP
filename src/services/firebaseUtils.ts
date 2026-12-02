// src/services/firebaseUtils.ts
// Shared Firebase error utilities used across services.

/**
 * Check whether an error is a Firestore/Firebase permission-denied error.
 * Useful for silently ignoring expected permission failures (e.g. reading
 * private user profiles when the current user is not the owner).
 */
export function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false;

  const code = typeof (error as any)?.code === 'string' ? (error as any).code.toLowerCase() : '';
  const message = typeof (error as any)?.message === 'string' ? (error as any).message.toLowerCase() : '';

  return code === 'permission-denied'
    || message.includes('permission denied')
    || message.includes('missing or insufficient permissions')
    || message.includes('insufficient permissions');
}

/**
 * Extract a human-readable error message from an unknown thrown value.
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error === undefined) return 'undefined';
  try {
    const s = JSON.stringify(error);
    return s === undefined ? 'Unknown error' : s;
  } catch {
    return 'Unknown error';
  }
}
