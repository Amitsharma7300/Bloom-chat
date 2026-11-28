import { NativeModules, Platform } from 'react-native';

interface NativeCallAudio {
  startCallAudio?: (speakerOn: boolean) => Promise<boolean>;
  setSpeakerphoneOn?: (enabled: boolean) => Promise<boolean>;
  stopCallAudio?: () => Promise<boolean>;
  isSpeakerphoneOn?: () => Promise<boolean>;
}

const nativeAudio: NativeCallAudio | undefined = NativeModules.CallAudioModule;
const inCallManager: {
  start?: (opts?: { media?: 'audio' | 'video' }) => void;
  stop?: () => void;
  setForceSpeakerphoneOn?: (flag: boolean | null) => void;
  setSpeakerphoneOn?: (flag: boolean) => void;
} | undefined = NativeModules.InCallManager;

export async function startCallAudio(mode: 'Voice' | 'Video', defaultSpeaker: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (nativeAudio?.startCallAudio) {
      await nativeAudio.startCallAudio(defaultSpeaker);
      return;
    }
    if (inCallManager?.start) {
      inCallManager.start({ media: mode === 'Video' ? 'video' : 'audio' });
      inCallManager.setForceSpeakerphoneOn?.(defaultSpeaker);
      inCallManager.setSpeakerphoneOn?.(defaultSpeaker);
    }
  } catch {
    // Graceful no-op in Expo Go when custom native audio module isn't linked
  }
}

export async function setSpeakerphone(enabled: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (nativeAudio?.setSpeakerphoneOn) {
      await nativeAudio.setSpeakerphoneOn(enabled);
      return;
    }
    if (inCallManager) {
      inCallManager.setForceSpeakerphoneOn?.(enabled);
      inCallManager.setSpeakerphoneOn?.(enabled);
    }
  } catch {
    // Graceful no-op when native audio router isn't linked
  }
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
