import { useEffect } from 'react';
import { Alert, Platform } from 'react-native';

let screenCaptureModule: typeof import('expo-screen-capture') | null | undefined;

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

/**
 * Prevents screenshots & screen recording on Android (FLAG_SECURE via expo-screen-capture)
 * and detects/alerts on iOS, plus blocks context-menu/print-screen where possible on web.
 */
export function useScreenProtection(key = 'bloom-global', enabled = true, onScreenshotAttempt?: () => void) {
  useEffect(() => {
    if (!enabled) return;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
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

    let active = true;
    void ScreenCapture.preventScreenCaptureAsync(key).catch(() => {});

    const subscription = ScreenCapture.addScreenshotListener(() => {
      if (!active) return;
      onScreenshotAttempt?.();
      Alert.alert(
        'Screenshots are restricted',
        'To protect member privacy, screenshots and screen recordings of chats and shared images are not permitted on Bloom.'
      );
    });

    return () => {
      active = false;
      subscription?.remove();
      void ScreenCapture.allowScreenCaptureAsync(key).catch(() => {});
    };
  }, [enabled, key, onScreenshotAttempt]);
}
