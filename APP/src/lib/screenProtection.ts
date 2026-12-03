import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'bloom.privacy.capture_guard.v1';

let screenCaptureModule: typeof import('expo-screen-capture') | null | undefined;
let cachedEnabled = true;
const listeners = new Set<(enabled: boolean) => void>();

function getScreenCapture() {
  if (screenCaptureModule !== undefined) return screenCaptureModule;
  if (Platform.OS === 'web') {
    screenCaptureModule = null;
    return null;
  }
  try {
    screenCaptureModule = require('expo-screen-capture');
  } catch {
    screenCaptureModule = null;
  }
  return screenCaptureModule ?? null;
}

export async function loadScreenProtectionEnabled(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const next = raw === null ? true : raw === '1';
    cachedEnabled = next;
    listeners.forEach((fn) => fn(next));
    return next;
  } catch {
    return cachedEnabled;
  }
}

export async function saveScreenProtectionEnabled(enabled: boolean): Promise<void> {
  cachedEnabled = enabled;
  listeners.forEach((fn) => fn(enabled));
  try {
    await AsyncStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Keep in-memory state if storage fails
  }
  const ScreenCapture = getScreenCapture();
  if (ScreenCapture) {
    if (enabled) {
      void ScreenCapture.preventScreenCaptureAsync('bloom-global').catch(() => {});
    } else {
      void ScreenCapture.allowScreenCaptureAsync('bloom-global').catch(() => {});
    }
  }
}

export function useScreenProtectionState(): boolean {
  const [enabled, setEnabled] = useState(cachedEnabled);
  useEffect(() => {
    listeners.add(setEnabled);
    void loadScreenProtectionEnabled();
    return () => {
      listeners.delete(setEnabled);
    };
  }, []);
  return enabled;
}

/**
 * Silently prevents screen capture on Android (FLAG_SECURE via expo-screen-capture)
 * and blocks capture shortcuts on web, governed by the deep Settings ON/OFF preference
 * (defaults to ON). Never displays any visible UI text or alert banners.
 */
export function useScreenProtection(key = 'bloom-global', enabled = true, onScreenshotAttempt?: () => void) {
  const globalEnabled = useScreenProtectionState();
  const activeGuard = enabled && globalEnabled;

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (!activeGuard) return;
      const preventContext = (e: MouseEvent) => { e.preventDefault(); };
      const preventKeys = (e: KeyboardEvent) => {
        if (e.key === 'PrintScreen' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p')) {
          e.preventDefault();
          onScreenshotAttempt?.();
        }
      };
      window.addEventListener('contextmenu', preventContext);
      window.addEventListener('keydown', preventKeys);
      return () => {
        window.removeEventListener('contextmenu', preventContext);
        window.removeEventListener('keydown', preventKeys);
      };
    }

    const ScreenCapture = getScreenCapture();
    if (!ScreenCapture) return;

    if (!activeGuard) {
      void ScreenCapture.allowScreenCaptureAsync(key).catch(() => {});
      return;
    }

    let mounted = true;
    void ScreenCapture.preventScreenCaptureAsync(key).catch(() => {});

    const subscription = ScreenCapture.addScreenshotListener(() => {
      if (!mounted) return;
      onScreenshotAttempt?.();
    });

    return () => {
      mounted = false;
      subscription?.remove();
      void ScreenCapture.allowScreenCaptureAsync(key).catch(() => {});
    };
  }, [activeGuard, key, onScreenshotAttempt]);
}
