// src/context/PermissionsContext.tsx
import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';

export type PermissionKey = 'notifications' | 'maps' | 'voice' | 'camera';

interface PermissionState {
  /** Current permission states */
  permissions: Record<PermissionKey, boolean>;
  /** Whether the context has loaded from storage */
  ready: boolean;
  /** Check if a specific permission is granted */
  isGranted: (key: PermissionKey) => boolean;
  /** Toggle a permission on/off */
  toggle: (key: PermissionKey, value: boolean) => void;
  /** Request a permission (shows OS prompt if needed) */
  request: (key: PermissionKey) => Promise<boolean>;
}

const STORAGE_KEY = 'catour.permissions';

const defaults: Record<PermissionKey, boolean> = {
  notifications: true,
  maps: true,
  voice: true,
  camera: false,
};

const PermissionsContext = createContext<PermissionState | undefined>(undefined);

export const PermissionsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [permissions, setPermissions] = useState<Record<PermissionKey, boolean>>(defaults);
  const [ready, setReady] = useState(false);

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as Partial<Record<PermissionKey, boolean>>;
        setPermissions(prev => ({ ...prev, ...stored }));
      }
    } catch { /* ignore */ }
    setReady(true);
  }, []);

  // Persist to localStorage whenever permissions change
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(permissions));
    } catch { /* ignore */ }
  }, [permissions, ready]);

  const isGranted = useCallback((key: PermissionKey): boolean => {
    return permissions[key] ?? false;
  }, [permissions]);

  const toggle = useCallback((key: PermissionKey, value: boolean) => {
    setPermissions(prev => ({ ...prev, [key]: value }));
  }, []);

  const request = useCallback(async (key: PermissionKey): Promise<boolean> => {
    try {
      switch (key) {
        case 'notifications': {
          if (!('Notification' in window)) return false;
          if (Notification.permission === 'granted') return true;
          if (Notification.permission === 'denied') return false;
          const result = await Notification.requestPermission();
          return result === 'granted';
        }
        case 'maps': {
          if (!navigator.geolocation) return false;
          return new Promise<boolean>((resolve) => {
            navigator.geolocation.getCurrentPosition(
              () => resolve(true),
              () => resolve(false),
              { timeout: 10000 }
            );
          });
        }
        case 'voice': {
          if (!navigator.mediaDevices?.getUserMedia) return false;
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach(t => t.stop());
          return true;
        }
        case 'camera': {
          if (!navigator.mediaDevices?.getUserMedia) return false;
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          stream.getTracks().forEach(t => t.stop());
          return true;
        }
        default:
          return false;
      }
    } catch {
      return false;
    }
  }, []);

  return (
    <PermissionsContext.Provider value={{ permissions, ready, isGranted, toggle, request }}>
      {children}
    </PermissionsContext.Provider>
  );
};

export const usePermissions = (): PermissionState => {
  const ctx = useContext(PermissionsContext);
  if (!ctx) throw new Error('usePermissions must be used inside <PermissionsProvider>');
  return ctx;
};
