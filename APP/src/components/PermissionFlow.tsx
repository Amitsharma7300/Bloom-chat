import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform } from 'react-native';
import * as Location from 'expo-location';
import { View, Text, TouchableOpacity } from './ThemedPrimitives';
import { palette } from '../constants/theme';
import { detectCurrentLocation } from '../lib/location';
import * as api from '../lib/api';
import { PermissionSession, type PermissionKind as Kind, type PermissionState as Permission } from '../lib/permissionSession';
import type { SessionUser } from '../types/chat';

async function status(kind: Kind, request = false): Promise<Permission> {
  if (Platform.OS === 'web') {
    if (kind === 'notifications') {
      if (typeof Notification === 'undefined' || !window.isSecureContext) return { granted: false, blocked: false, supported: false };
      const permission = request ? await Notification.requestPermission() : Notification.permission;
      return { granted: permission === 'granted', blocked: permission === 'denied', supported: true };
    }
    if (!navigator.geolocation || !window.isSecureContext) return { granted: false, blocked: false, supported: false };
    if (request) {
      await new Promise<void>((resolve, reject) => navigator.geolocation.getCurrentPosition(() => resolve(), reject, { timeout: 12000 }));
      return { granted: true, blocked: false, supported: true };
    }
    try {
      const permission = await navigator.permissions.query({ name: 'geolocation' });
      return { granted: permission.state === 'granted', blocked: permission.state === 'denied', supported: true };
    } catch { return { granted: false, blocked: false, supported: true }; }
  }
  if (kind === 'location') {
    const permission = request ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
    return { granted: permission.granted, blocked: !permission.canAskAgain, supported: true };
  }
  const Notifications = await import('expo-notifications');
  if (request && Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'Bloom', importance: Notifications.AndroidImportance.DEFAULT });
  const permission = request ? await Notifications.requestPermissionsAsync() : await Notifications.getPermissionsAsync();
  return { granted: permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL, blocked: !permission.canAskAgain, supported: true };
}

export default function PermissionFlow({ enabled, userId, onUserUpdate, onReady }: { enabled: boolean; userId: string; onUserUpdate: (user: SessionUser) => void; onReady: () => void }) {
  const session = useRef(new PermissionSession(status)).current;
  const handled = { current: session.handled };
  const [current, setCurrent] = useState<Kind | null>(null);
  const [permission, setPermission] = useState<Permission | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = useRef(onReady); ready.current = onReady;
  const checked = useRef(false);
  const advance = async () => {
    const next = await session.next();
    if (next) { setPermission(next.state); setCurrent(next.kind); setError(''); return; }
    setCurrent(null); ready.current();
  };
  useEffect(() => {
    if (!enabled || checked.current) return;
    checked.current = true;
    void advance();
  }, [enabled, userId]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active' || !current) return;
      void status(current).then(next => {
        setPermission(next);
        if (next.granted) { handled.current.add(current); void advance(); }
      }).catch(() => {});
    });
    return () => listener.remove();
  }, [current]);
  const allow = async () => {
    if (!current || busy) return;
    setBusy(true); setError('');
    try {
      const next = await session.request(current); setPermission(next);
      if (next.granted) {
        handled.current.add(current);
        if (current === 'location') {
          try { const location = await detectCurrentLocation(); onUserUpdate(await api.updateLocation({ ...location })); }
          catch { /* GPS or reverse geocoding can fail independently of permission. Profile supports retry. */ }
        }
        await advance();
      } else { handled.current.add(current); setError('Permission is off. You can continue and enable it in Settings later.'); }
    } catch (err) {
      handled.current.add(current);
      try { setPermission(await status(current)); } catch { /* Keep the current explanation. */ }
      setError(err instanceof Error ? err.message : 'Permission could not be enabled. You can continue.');
    } finally { setBusy(false); }
  };
  return <Modal visible={enabled && current !== null} transparent animationType="fade" onRequestClose={() => { if (!busy && current) { handled.current.add(current); void advance(); } }}>
    <View style={{ flex: 1, padding: 24, backgroundColor: 'rgba(25,8,15,0.6)', justifyContent: 'center' }}>
      <View style={{ backgroundColor: palette.canvas, borderRadius: 24, padding: 24, gap: 16, maxWidth: 420, width: '100%', alignSelf: 'center' }}>
        <Text style={{ fontSize: 22, color: palette.ink, fontWeight: '800' }}>{current === 'location' ? 'Location permission' : 'Notification permission'}</Text>
        <Text style={{ color: palette.inkSoft }}>{current === 'location' ? 'Enable location to find people nearby. Your sharing preferences stay in your control.' : 'Enable notifications to receive Bloom alerts. Your in-app notifications are always available.'}</Text>
        {permission?.blocked && <Text style={{ color: palette.inkSoft }}>{Platform.OS === 'web' ? 'Permission is blocked. Open this site’s permissions in your browser settings to enable it.' : 'Permission is blocked. Open Settings to enable it for Bloom.'}</Text>}
        {permission && !permission.supported && <Text style={{ color: palette.inkSoft }}>This permission is unavailable in this environment. You can continue and manage it on a supported device.</Text>}
        {!!error && <Text style={{ color: palette.danger }}>{error}</Text>}
        {permission?.blocked && Platform.OS !== 'web' ? <TouchableOpacity disabled={busy} onPress={() => { void Linking.openSettings().catch(() => setError('Open your device Settings and select Bloom.')); }} style={{ padding: 14, backgroundColor: palette.coral, borderRadius: 14 }}><Text style={{ color: '#FFF', textAlign: 'center' }}>Open Settings</Text></TouchableOpacity> : permission?.supported && !handled.current.has(current!) && <TouchableOpacity disabled={busy} onPress={() => { void allow(); }} style={{ padding: 14, backgroundColor: palette.coral, borderRadius: 14 }}><Text style={{ color: '#FFF', textAlign: 'center' }}>{busy ? 'Checking…' : 'Allow'}</Text></TouchableOpacity>}
        <TouchableOpacity disabled={busy} onPress={() => { if (current) handled.current.add(current); void advance(); }} style={{ padding: 12 }}><Text style={{ textAlign: 'center', color: palette.inkSoft }}>Continue</Text></TouchableOpacity>
      </View>
    </View>
  </Modal>;
}
