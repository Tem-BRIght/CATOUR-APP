// src/context/OnboardingContext.tsx
import React, { createContext, useContext, useState, ReactNode } from 'react';

const STORAGE_KEY = 'catour-onboarding-completed';

interface OnboardingState {
  hasCompleted: boolean;
  complete: () => void;
  reset: () => void;
}

const OnboardingContext = createContext<OnboardingState | undefined>(undefined);

export const OnboardingProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [hasCompleted, setHasCompleted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const complete = () => {
    setHasCompleted(true);
    try { localStorage.setItem(STORAGE_KEY, 'true'); } catch { /* ignore */ }
  };

  const reset = () => {
    setHasCompleted(false);
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  };

  return (
    <OnboardingContext.Provider value={{ hasCompleted, complete, reset }}>
      {children}
    </OnboardingContext.Provider>
  );
};

export const useOnboarding = (): OnboardingState => {
  const ctx = useContext(OnboardingContext);
  if (!ctx) throw new Error('useOnboarding must be used inside <OnboardingProvider>');
  return ctx;
};
