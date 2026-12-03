import { Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';

export interface PermissionSnapshot {
  locationGranted: boolean;
  locationCanAskAgain: boolean;
  notificationGranted: boolean;
  notificationCanAskAgain: boolean;
}

const nativeHelper = NativeModules.VpnDetectorModule as {
  areNotificationsEnabled?: () => Promise<boolean>;
} | undefined;

export async function getLocationPermissionState(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (Platform.OS === 'web') return { granted: true, canAskAgain: false };
  try {
    const Location = require('expo-location') as typeof import('expo-location');
    const perm = await Location.getForegroundPermissionsAsync();
    return { granted: perm.status === 'granted', canAskAgain: perm.canAskAgain ?? true };
  } catch {
    return { granted: false, canAskAgain: true };
  }
}

export async function requestLocationAccess(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (Platform.OS === 'web') return { granted: true, canAskAgain: false };
  try {
    const Location = require('expo-location') as typeof import('expo-location');
    const perm = await Location.requestForegroundPermissionsAsync();
    return { granted: perm.status === 'granted', canAskAgain: perm.canAskAgain ?? true };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export async function getNotificationPermissionState(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (Platform.OS === 'web') return { granted: true, canAskAgain: false };
  if (Platform.OS !== 'android') return { granted: true, canAskAgain: true };
  try {
    let osEnabled = true;
    if (nativeHelper?.areNotificationsEnabled) {
      osEnabled = Boolean(await nativeHelper.areNotificationsEnabled());
    }
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 0;
    if (apiLevel >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
      const hasPerm = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      return { granted: hasPerm && osEnabled, canAskAgain: !hasPerm };
    }
    return { granted: osEnabled, canAskAgain: !osEnabled };
  } catch {
    return { granted: false, canAskAgain: true };
  }
}

export async function requestNotificationAccess(): Promise<{ granted: boolean; blocked: boolean }> {
  if (Platform.OS === 'web') return { granted: true, blocked: false };
  if (Platform.OS !== 'android') return { granted: true, blocked: false };
  try {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 0;
    if (apiLevel >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS, {
        title: 'Allow Bloom Notifications',
        message: 'Get notified when you receive new messages, friend requests, calls, or mails.',
        buttonPositive: 'Allow',
        buttonNegative: 'Block',
      });
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        let osEnabled = true;
        if (nativeHelper?.areNotificationsEnabled) {
          osEnabled = Boolean(await nativeHelper.areNotificationsEnabled());
        }
        return { granted: osEnabled, blocked: !osEnabled };
      }
      return {
        granted: false,
        blocked: result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN || result === PermissionsAndroid.RESULTS.DENIED,
      };
    }
    const state = await getNotificationPermissionState();
    return { granted: state.granted, blocked: !state.granted };
  } catch {
    return { granted: false, blocked: true };
  }
}

export async function getLaunchPermissionSnapshot(): Promise<PermissionSnapshot> {
  const [loc, notif] = await Promise.all([
    getLocationPermissionState(),
    getNotificationPermissionState(),
  ]);
  return {
    locationGranted: loc.granted,
    locationCanAskAgain: loc.canAskAgain,
    notificationGranted: notif.granted,
    notificationCanAskAgain: notif.canAskAgain,
  };
}

export function openAppPermissionSettings() {
  void Linking.openSettings().catch(() => {});
}
