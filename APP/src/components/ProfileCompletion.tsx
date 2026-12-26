import React from 'react';
import { View, Text, TouchableOpacity } from './ThemedPrimitives';
import { palette } from '../constants/theme';
import type { SessionUser } from '../types/chat';
import { profileCompletion } from '../lib/profileCompletion';

export default function ProfileCompletion({ user, onComplete }: { user: SessionUser; onComplete?: () => void }) {
  const { percent, remaining } = profileCompletion(user);
  return <View style={{ padding: 18, borderRadius: 20, backgroundColor: palette.surface, marginVertical: 12, gap: 10 }}>
    <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '800' }}>Complete Your Profile</Text>
    <Text style={{ color: palette.inkSoft }}>{percent}% complete</Text>
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }} style={{ height: 7, borderRadius: 4, backgroundColor: palette.surfaceAlt, overflow: 'hidden' }}>
      <View style={{ width: `${percent}%`, height: 7, backgroundColor: palette.coral, borderRadius: 4 }} />
    </View>
    {remaining.map(label => <Text key={label} style={{ color: palette.inkSoft, fontSize: 12 }}>{label}</Text>)}
    {percent < 100 && onComplete && <TouchableOpacity onPress={onComplete} style={{ backgroundColor: palette.coral, padding: 12, borderRadius: 14, alignItems: 'center' }}><Text style={{ color: '#FFF', fontWeight: '800' }}>Complete Your Profile</Text></TouchableOpacity>}
  </View>;
}
