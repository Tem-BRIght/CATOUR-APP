const PROFILE_PIC_KEY = 'profilePic';

/**
 * Returns the cached profile picture URL.
 * Supports both Firebase Storage URLs and legacy base64 data URLs.
 */
export function getProfilePicCache(): string | null {
  if (typeof window === 'undefined') return null;

  for (const value of [
    sessionStorage.getItem(PROFILE_PIC_KEY),
    localStorage.getItem(PROFILE_PIC_KEY),
  ]) {
    if (!value) continue;
    // Accept both base64 data URLs and Firebase Storage URLs
    if (value.startsWith('data:image/') || value.startsWith('http')) return value;
  }

  return null;
}

/**
 * Caches the profile picture URL.
 * Accepts both Firebase Storage URLs and legacy base64 data URLs.
 * URLs are much smaller than base64 (~200 bytes vs ~200KB).
 */
export function setProfilePicCache(value: string | null): void {
  if (typeof window === 'undefined') return;

  try {
    if (!value) {
      sessionStorage.removeItem(PROFILE_PIC_KEY);
      localStorage.removeItem(PROFILE_PIC_KEY);
      return;
    }

    // Accept both base64 data URLs and Firebase Storage URLs
    const isBase64 = value.startsWith('data:image/');
    const isUrl = value.startsWith('http');
    if (!isBase64 && !isUrl) return;

    // For base64, truncate to prevent storage overflow
    // For URLs, no truncation needed (they're short)
    const safeValue = isBase64 ? value.slice(0, 900_000) : value;
    sessionStorage.setItem(PROFILE_PIC_KEY, safeValue);
    localStorage.setItem(PROFILE_PIC_KEY, safeValue);
  } catch (err) {
    console.warn('[profileImageStorage] Failed to write profile picture cache:', err);
  }
}
