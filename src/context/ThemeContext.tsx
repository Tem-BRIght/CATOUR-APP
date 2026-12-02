// src/context/ThemeContext.tsx
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeState {
  /** Resolved theme (never 'system' — always 'light' or 'dark') */
  resolved: 'light' | 'dark';
  /** User preference which may be 'system' */
  preference: ThemeMode;
  /** Set the user preference */
  setPreference: (mode: ThemeMode) => void;
  /** Quick toggle between light ↔ dark (ignores 'system') */
  toggle: () => void;
}

const STORAGE_KEY = 'catour-theme-preference';

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function resolve(preference: ThemeMode): 'light' | 'dark' {
  return preference === 'system' ? getSystemTheme() : preference;
}

const ThemeContext = createContext<ThemeState | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [preference, setPreferenceState] = useState<ThemeMode>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) as ThemeMode | null;
      if (stored && ['light', 'dark', 'system'].includes(stored)) return stored;
    } catch { /* ignore */ }
    return 'system';
  });

  const [resolved, setResolved] = useState<'light' | 'dark'>(() => resolve(preference));

  // Sync <html> class + CSS custom property whenever resolved theme changes
  useEffect(() => {
    const root = document.documentElement;
    // Remove all theme classes first
    root.classList.remove('ion-palette-dark', 'ion-palette-light', 'dark', 'light');
    // Add the resolved theme class
    root.classList.add(`ion-palette-${resolved}`);
    root.classList.add(resolved);
    // Set data-theme attribute for CSS selectors
    root.setAttribute('data-theme', resolved);
    // Update meta theme-color for mobile browsers
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', resolved === 'dark' ? '#08121f' : '#f0f6fd');
    }
  }, [resolved]);

  // Re-resolve when preference changes
  useEffect(() => {
    setResolved(resolve(preference));
  }, [preference]);

  // Re-resolve on system theme change when preference is 'system'
  useEffect(() => {
    if (preference !== 'system') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => setResolved(getSystemTheme());
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, [preference]);

  const setPreference = (mode: ThemeMode) => {
    setPreferenceState(mode);
    try { localStorage.setItem(STORAGE_KEY, mode); } catch { /* ignore */ }
  };

  const toggle = () => {
    setPreference(resolved === 'dark' ? 'light' : 'dark');
  };

  return (
    <ThemeContext.Provider value={{ resolved, preference, setPreference, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeState => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
};
