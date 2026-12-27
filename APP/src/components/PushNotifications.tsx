import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as api from '../lib/api';
import { notificationTarget, type NotificationTarget } from '../lib/notificationTarget';

export default function PushNotifications({ userId, enabled, onOpen, onReceived }: {
  userId: string; enabled: boolean; onOpen: (target: NotificationTarget) => void; onReceived: () => void;
}) {
  const callbacks = useRef({ enabled, onOpen, onReceived });
  callbacks.current = { enabled, onOpen, onReceived };
  const sync = useRef<() => void>(() => {});
  const flush = useRef<() => void>(() => {});
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    let disposed = false;
    let registering = false;
    let pending: import('expo-notifications').NotificationResponse | null = null;
    const consumed = new Set<string>();
    const receiveResponse = (response: import('expo-notifications').NotificationResponse) => {
      if (disposed || consumed.has(response.notification.request.identifier)) return;
      pending = response;
      flush.current();
    };
    flush.current = () => {
      if (!pending || disposed || !callbacks.current.enabled) return;
      const response = pending;
      pending = null;
      consumed.add(response.notification.request.identifier);
      const target = notificationTarget(response.notification.request.content.data ?? {}, userId);
      if (target) callbacks.current.onOpen(target);
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
    };
    const register = async () => {
      if (disposed || registering || !callbacks.current.enabled) return;
      registering = true;
      try {
        if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', {
          name: 'Bloom alerts', importance: Notifications.AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 250, 250, 250],
        });
        const permission = await Notifications.getPermissionsAsync();
        const allowed = permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
        if (!allowed) {
          const token = await api.getSavedPushToken();
          if (token && !disposed) { await api.unregisterPushDevice(token); await api.savePushToken(null); }
          return;
        }
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || undefined });
        if (disposed) return;
        await api.registerPushDevice(token, Platform.OS as 'android' | 'ios', userId);
        if (disposed) return;
        const previous = await api.getSavedPushToken();
        if (previous && previous !== token) await api.unregisterPushDevice(previous);
        await api.savePushToken(token);
      } catch (error) {
        console.warn('Bloom push registration failed; will retry on resume or in 60 seconds.', error instanceof Error ? error.message : 'Unknown error');
      } finally { registering = false; }
    };
    sync.current = () => { void register(); };
    Notifications.setNotificationHandler({ handleNotification: async notification => {
      const ownAccount = notification.request.content.data?.userId === userId;
      return { shouldShowBanner: ownAccount, shouldShowList: ownAccount, shouldPlaySound: ownAccount, shouldSetBadge: false };
    } });
    const received = Notifications.addNotificationReceivedListener(notification => {
      if (!disposed && notification.request.content.data?.userId === userId) callbacks.current.onReceived();
    });
    const responses = Notifications.addNotificationResponseReceivedListener(receiveResponse);
    const tokenChanges = Notifications.addPushTokenListener(() => { void register(); });
    const state = AppState.addEventListener('change', value => { if (value === 'active') { void register(); callbacks.current.onReceived(); } });
    void Notifications.getLastNotificationResponseAsync().then(response => { if (response) receiveResponse(response); }).catch(() => {});
    const timer = setInterval(() => { if (AppState.currentState === 'active') void register(); }, 60_000);
    void register();
    return () => {
      disposed = true; clearInterval(timer); received.remove(); responses.remove(); tokenChanges.remove(); state.remove();
      sync.current = () => {}; flush.current = () => {};
      Notifications.setNotificationHandler(null);
    };
  }, [userId]);
  useEffect(() => { if (enabled) { sync.current(); flush.current(); } }, [enabled, userId]);
  return null;
}
