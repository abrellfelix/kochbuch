import { Capacitor, registerPlugin } from '@capacitor/core';

interface KeepAwakeNativePlugin {
  keepAwake(): Promise<{ isKeptAwake: boolean }>;
  allowSleep(): Promise<{ isKeptAwake: boolean }>;
}

const KeepAwakeNative = registerPlugin<KeepAwakeNativePlugin>('KeepAwake');

let webWakeLock: WakeLockSentinel | null = null;
let desiredAwake = false;
let visibilityListenerAttached = false;

async function requestWebWakeLock(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock?.request) {
    return false;
  }
  try {
    if (webWakeLock && !webWakeLock.released) {
      return true;
    }
    webWakeLock = await navigator.wakeLock.request('screen');
    webWakeLock.addEventListener('release', () => {
      webWakeLock = null;
    });
    return true;
  } catch {
    return false;
  }
}

function ensureVisibilityListener(): void {
  if (visibilityListenerAttached || typeof document === 'undefined') return;
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && desiredAwake) {
      if (Capacitor.isNativePlatform()) {
        KeepAwakeNative.keepAwake().catch(() => {});
      } else {
        requestWebWakeLock().catch(() => {});
      }
    }
  });
}

export type KeepAwakeBackend = 'native' | 'wakelock' | 'unsupported';

/**
 * Enables or disables screen keep-awake ("Kochen-Modus"):
 * - On Android APK (Capacitor): sets/clears Android WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON.
 * - On Web / PWA: acquires/releases the Screen Wake Lock API and re-acquires when returning to the tab.
 */
export async function setScreenKeepAwake(enabled: boolean): Promise<KeepAwakeBackend> {
  desiredAwake = enabled;
  ensureVisibilityListener();

  if (Capacitor.isNativePlatform()) {
    try {
      if (enabled) {
        await KeepAwakeNative.keepAwake();
      } else {
        await KeepAwakeNative.allowSleep();
      }
      return 'native';
    } catch {
      // Fallback to Web Wake Lock if native bridge failed
    }
  }

  if (enabled) {
    const acquired = await requestWebWakeLock();
    return acquired ? 'wakelock' : 'unsupported';
  } else {
    if (webWakeLock) {
      try {
        await webWakeLock.release();
      } catch {
        // Ignore already-released sentinel
      }
      webWakeLock = null;
    }
    return 'wakelock';
  }
}
