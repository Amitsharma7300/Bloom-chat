import { NativeModules, Platform } from 'react-native';

interface NativeVpnDetector {
  isVpnActive?: () => Promise<boolean>;
}

const nativeVpn: NativeVpnDetector | undefined = NativeModules.VpnDetectorModule;

/**
 * Returns true if an active VPN connection / tunnel is detected on the device.
 */
export async function checkVpnActive(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (nativeVpn?.isVpnActive) {
      return Boolean(await nativeVpn.isVpnActive());
    }
  } catch {
    // Graceful no-op when native detector is not linked
  }
  return false;
}

