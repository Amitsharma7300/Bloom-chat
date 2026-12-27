import React, { useEffect, useRef, useState } from 'react';
import { AppState, Modal } from 'react-native';
import { View, Text, TextInput, TouchableOpacity, Ionicons } from './ThemedPrimitives';
import ProfileCompletion from './ProfileCompletion';
import KeyboardSafeView from './KeyboardSafeView';
import { profileCompletion } from '../lib/profileCompletion';
import { nextProfileReminder, PROFILE_REMINDER_THRESHOLD } from '../lib/profileReminderPolicy';
import * as api from '../lib/api';
import type { SessionUser } from '../types/chat';
import { palette } from '../constants/theme';

export default function ProfileReminder({ user, enabled, onComplete, onUserUpdate }: { user: SessionUser; enabled: boolean; onComplete: () => void; onUserUpdate: (user: SessionUser) => void }) {
  const [kind, setKind] = useState<'age' | 'profile' | null>(null);
  const [shown, setShown] = useState(0);
  const [nextDueAt, setNextDueAt] = useState(() => Date.now() + 4000);
  const [age, setAge] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const appState = useRef(AppState.currentState);
  const wasBackground = useRef(AppState.currentState === 'background');
  const { percent } = profileCompletion(user);
  const dismiss = () => { setKind(null); setNextDueAt(Date.now() + 90000); };
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') wasBackground.current = true;
      const returned = wasBackground.current && state === 'active';
      if (returned) wasBackground.current = false;
      appState.current = state;
      if (returned) { setKind(null); setShown(0); setAge(''); setConfirmed(false); setError(''); setNextDueAt(Date.now() + 4000); }
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    const next = nextProfileReminder(percent, Boolean(user.ageConfirmed), shown);
    if (!enabled || kind || !next) return;
    const timer = setTimeout(() => { setShown(count => count + 1); setKind(next); }, Math.max(0, nextDueAt - Date.now()));
    return () => clearTimeout(timer);
  }, [enabled, kind, percent, user.ageConfirmed, shown, nextDueAt]);
  const saveAge = async () => {
    if (busy) return;
    if (!/^\d{2,3}$/.test(age) || Number(age) < 18 || Number(age) > 120 || !confirmed) { setError('Enter your actual age between 18 and 120 and confirm it.'); return; }
    setBusy(true); setError('');
    try { onUserUpdate(await api.updateProfile({ age: Number(age), ageConfirmed: true })); dismiss(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save your age. Please retry.'); }
    finally { setBusy(false); }
  };
  const ageDialog = kind === 'age' && !user.ageConfirmed;
  return <Modal visible={Boolean(kind && enabled && percent < PROFILE_REMINDER_THRESHOLD)} transparent animationType="fade" onRequestClose={() => { if (!busy) dismiss(); }}>
    <KeyboardSafeView style={{ flex: 1, backgroundColor: 'rgba(25,8,15,0.6)', justifyContent: 'center', padding: 24 }}>
      <View style={{ backgroundColor: palette.canvas, padding: 18, borderRadius: 24, width: '100%', maxWidth: 420, alignSelf: 'center', gap: 14 }}>
        {ageDialog ? <>
          <Text style={{ fontSize: 22, fontWeight: '800', color: palette.ink }}>Confirm Your Age</Text>
          <Text style={{ color: palette.inkSoft }}>Enter your actual age to complete your profile and access eligible features.</Text>
          <TextInput accessibilityLabel="Actual age" placeholder="18" placeholderTextColor={palette.inkMuted} value={age} onChangeText={value => { setAge(value.replace(/[^0-9]/g, '')); setConfirmed(false); }} keyboardType="number-pad" maxLength={3} editable={!busy} style={{ backgroundColor: palette.surface, borderColor: palette.line, borderWidth: 1, borderRadius: 12, padding: 12, color: palette.ink }} />
          <TouchableOpacity disabled={busy || !age} accessibilityRole="checkbox" accessibilityState={{ checked: confirmed }} onPress={() => setConfirmed(!confirmed)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name={confirmed ? 'checkbox' : 'square-outline'} size={23} color={palette.coral} /><Text style={{ color: palette.inkSoft, flex: 1 }}>I confirm this is my actual age.</Text>
          </TouchableOpacity>
          {!!error && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{error}</Text>}
          <TouchableOpacity disabled={busy} onPress={() => { void saveAge(); }} style={{ padding: 14, backgroundColor: palette.coral, borderRadius: 14 }}><Text style={{ color: '#FFF', textAlign: 'center', fontWeight: '800' }}>{busy ? 'Saving...' : 'Confirm Age'}</Text></TouchableOpacity>
        </> : <>
          <ProfileCompletion user={user} />
          <TouchableOpacity onPress={() => { dismiss(); onComplete(); }} style={{ padding: 14, backgroundColor: palette.coral, borderRadius: 14 }}><Text style={{ color: '#FFF', textAlign: 'center', fontWeight: '800' }}>Complete Profile</Text></TouchableOpacity>
        </>}
        <TouchableOpacity disabled={busy} onPress={dismiss} style={{ padding: 12 }}><Text style={{ color: palette.inkSoft, textAlign: 'center' }}>Maybe Later</Text></TouchableOpacity>
      </View>
    </KeyboardSafeView>
  </Modal>;
}
