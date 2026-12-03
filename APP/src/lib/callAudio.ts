import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

export type AudioRoute = 'bluetooth' | 'speaker' | 'earpiece';

export interface AudioRouteState {
  route: AudioRoute;
  bluetoothAvailable: boolean;
  bluetoothName: string | null;
  switched?: boolean;
}

interface NativeCallAudio {
  startCallAudio?: (defaultSpeaker: boolean) => Promise<AudioRouteState | boolean>;
  setAudioRoute?: (route: AudioRoute) => Promise<AudioRouteState>;
  getAudioState?: () => Promise<AudioRouteState>;
  setSpeakerphoneOn?: (enabled: boolean) => Promise<boolean>;
  stopCallAudio?: () => Promise<boolean>;
  isSpeakerphoneOn?: () => Promise<boolean>;
}

const nativeAudio: NativeCallAudio | undefined = NativeModules.CallAudioModule;
const inCallManager: {
  start?: (opts?: { media?: 'audio' | 'video'; auto?: boolean }) => void;
  stop?: () => void;
  setForceSpeakerphoneOn?: (flag: boolean | null) => void;
  setSpeakerphoneOn?: (flag: boolean) => void;
  chooseAudioRoute?: (route: 'BLUETOOTH' | 'SPEAKER_PHONE' | 'EARPIECE') => Promise<unknown>;
} | undefined = NativeModules.InCallManager;

function normalizeState(raw: AudioRouteState | boolean | undefined, fallbackRoute: AudioRoute): AudioRouteState {
  if (raw && typeof raw === 'object') {
    return {
      route: raw.route === 'bluetooth' || raw.route === 'speaker' || raw.route === 'earpiece' ? raw.route : fallbackRoute,
      bluetoothAvailable: Boolean(raw.bluetoothAvailable),
      bluetoothName: raw.bluetoothName ?? null,
      switched: raw.switched ?? true,
    };
  }
  return { route: fallbackRoute, bluetoothAvailable: false, bluetoothName: null, switched: true };
}

/**
 * Starts call audio routing.
 * If a Bluetooth device is already connected, native CallAudioModule automatically preserves
 * and routes audio through Bluetooth without disconnecting or overriding it.
 */
export async function startCallAudio(mode: 'Voice' | 'Video', defaultSpeaker: boolean): Promise<AudioRouteState> {
  const fallback: AudioRoute = defaultSpeaker ? 'speaker' : 'earpiece';
  if (Platform.OS === 'web') return { route: fallback, bluetoothAvailable: false, bluetoothName: null, switched: true };
  try {
    if (nativeAudio?.startCallAudio) {
      await requestBluetoothConnectPermission();
      const res = await nativeAudio.startCallAudio(defaultSpeaker);
      return normalizeState(res, fallback);
    }
    if (inCallManager?.start) {
      // On iOS/InCallManager, auto:true lets AVAudioSession preserve connected Bluetooth headsets
      inCallManager.start({ media: mode === 'Video' ? 'video' : 'audio', auto: true });
      if (defaultSpeaker) {
        inCallManager.setSpeakerphoneOn?.(true);
      }
      return { route: fallback, bluetoothAvailable: false, bluetoothName: null, switched: true };
    }
  } catch {
    // Graceful no-op in Expo Go when custom native audio module isn't linked
  }
  return { route: fallback, bluetoothAvailable: false, bluetoothName: null, switched: true };
}

export async function setAudioRoute(route: AudioRoute): Promise<AudioRouteState> {
  if (Platform.OS === 'web') return { route, bluetoothAvailable: false, bluetoothName: null, switched: route !== 'bluetooth' };
  try {
    if (nativeAudio?.setAudioRoute) {
      if (route === 'bluetooth') await requestBluetoothConnectPermission();
      const res = await nativeAudio.setAudioRoute(route);
      return normalizeState(res, route);
    }
    if (inCallManager) {
      if (inCallManager.chooseAudioRoute) {
        const mapped = route === 'bluetooth' ? 'BLUETOOTH' : route === 'speaker' ? 'SPEAKER_PHONE' : 'EARPIECE';
        await inCallManager.chooseAudioRoute(mapped);
        return { route, bluetoothAvailable: route === 'bluetooth', bluetoothName: null, switched: true };
      }
      if (route !== 'bluetooth') {
        inCallManager.setForceSpeakerphoneOn?.(route === 'speaker');
        inCallManager.setSpeakerphoneOn?.(route === 'speaker');
        return { route, bluetoothAvailable: false, bluetoothName: null, switched: true };
      }
    }
  } catch {
    // Graceful no-op when native audio router isn't linked
  }
  return { route: route === 'bluetooth' ? 'earpiece' : route, bluetoothAvailable: false, bluetoothName: null, switched: route !== 'bluetooth' };
}

async function requestBluetoothConnectPermission(): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return;
  const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  if (!permission || await PermissionsAndroid.check(permission)) return;
  await PermissionsAndroid.request(permission);
}

export async function getAudioState(): Promise<AudioRouteState> {
  if (Platform.OS === 'web') return { route: 'earpiece', bluetoothAvailable: false, bluetoothName: null, switched: true };
  try {
    if (nativeAudio?.getAudioState) {
      const res = await nativeAudio.getAudioState();
      return normalizeState(res, 'earpiece');
    }
  } catch {
    // Ignore when native module unavailable
  }
  return { route: 'earpiece', bluetoothAvailable: false, bluetoothName: null, switched: true };
}

export async function setSpeakerphone(enabled: boolean): Promise<void> {
  await setAudioRoute(enabled ? 'speaker' : 'earpiece');
}

export async function stopCallAudio(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (nativeAudio?.stopCallAudio) {
      await nativeAudio.stopCallAudio();
      return;
    }
    if (inCallManager?.stop) {
      inCallManager.setForceSpeakerphoneOn?.(null);
      inCallManager.stop();
    }
  } catch {
    // Ignore cleanup errors
  }
}
