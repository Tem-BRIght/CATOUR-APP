import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface OfflineState {
  /** Whether the device is currently offline */
  isOffline: boolean;
  /** Timestamp of when the device went offline (null if currently online) */
  wentOfflineAt: Date | null;
}

const OfflineContext = createContext<OfflineState>({
  isOffline: false,
  wentOfflineAt: null,
});

export const OfflineProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [state, setState] = useState<OfflineState>({
    isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
    wentOfflineAt: null,
  });

  useEffect(() => {
    const handleOnline = () => {
      setState({ isOffline: false, wentOfflineAt: null });
    };

    const handleOffline = () => {
      setState({ isOffline: true, wentOfflineAt: new Date() });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Sync initial state
    setState({
      isOffline: !navigator.onLine,
      wentOfflineAt: !navigator.onLine ? new Date() : null,
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <OfflineContext.Provider value={state}>
      {children}
    </OfflineContext.Provider>
  );
};

export const useOffline = (): OfflineState => {
  const ctx = useContext(OfflineContext);
  return ctx;
};
