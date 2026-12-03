import React, { useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import { Ionicons, LinearGradient, Text, TextInput, TouchableOpacity, View } from './ThemedPrimitives';
import KeyboardSafeView from './KeyboardSafeView';
import { palette, shadow } from '../constants/theme';
import { useKeyboard } from '../lib/useKeyboard';

interface Props {
  visible: boolean;
  currentAge: number;
  saving?: boolean;
  onSaveAge: (age: number) => Promise<void>;
  onDismiss: () => void;
}

export default function AgePromptModal({
  visible,
  currentAge,
  saving = false,
  onSaveAge,
  onDismiss,
}: Props) {
  const keyboard = useKeyboard();
  const [ageText, setAgeText] = useState(String(currentAge || 18));

  useEffect(() => {
    if (visible) {
      setAgeText(String(currentAge && currentAge >= 18 ? currentAge : 18));
    }
  }, [visible, currentAge]);

  const parsedAge = Math.floor(Number(ageText));
  const validAge = Number.isFinite(parsedAge) && parsedAge >= 18 && parsedAge <= 99;

  const stepAge = (delta: number) => {
    const base = validAge ? parsedAge : 18;
    const next = Math.min(99, Math.max(18, base + delta));
    setAgeText(String(next));
  };

  const submit = () => {
    if (!validAge) {
      Alert.alert('Valid Age Required', 'Please enter an age between 18 and 99.');
      return;
    }
    void onSaveAge(parsedAge);
  };

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onDismiss}>
      <KeyboardSafeView style={styles.shade}>
        <View style={[styles.card, keyboard.visible && { marginBottom: 10 }]}>
          <View style={styles.iconWrap}>
            <Ionicons name="calendar" size={28} color={palette.coral} />
          </View>
          <Text style={styles.eyebrow}>PROFILE SETUP REQUIRED</Text>
          <Text style={styles.title}>Update Your Age</Text>
          <Text style={styles.body}>
            Your profile currently uses the default age (18). Confirm or update your real age (18+) to finish your profile setup.
          </Text>

          <View style={styles.stepperRow}>
            <TouchableOpacity accessibilityLabel="Decrease age" onPress={() => stepAge(-1)} style={styles.stepBtn}>
              <Ionicons name="remove" size={20} color={palette.ink} />
            </TouchableOpacity>
            <TextInput
              value={ageText}
              onChangeText={(t) => setAgeText(t.replace(/[^0-9]/g, '').slice(0, 2))}
              keyboardType="number-pad"
              maxLength={2}
              style={styles.ageInput}
            />
            <TouchableOpacity accessibilityLabel="Increase age" onPress={() => stepAge(1)} style={styles.stepBtn}>
              <Ionicons name="add" size={20} color={palette.ink} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity disabled={saving} onPress={submit} activeOpacity={0.86} style={[styles.btnShadow, saving && { opacity: 0.6 }]}>
            <LinearGradient colors={['#A52A4D', '#73112D']} style={styles.saveBtn}>
              <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
              <Text style={styles.saveBtnText}>{saving ? 'Saving…' : 'Save & Confirm Age'}</Text>
            </LinearGradient>
          </TouchableOpacity>

          <TouchableOpacity onPress={onDismiss} style={styles.laterBtn}>
            <Text style={styles.laterText}>Remind me later</Text>
          </TouchableOpacity>
        </View>
      </KeyboardSafeView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(20, 8, 16, 0.66)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  card: { width: '100%', maxWidth: 360, backgroundColor: palette.canvas, borderRadius: 28, padding: 22, alignItems: 'center', ...shadow.card },
  iconWrap: { width: 60, height: 60, borderRadius: 20, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  eyebrow: { color: palette.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: palette.ink, fontSize: 22, fontWeight: '900', marginTop: 6 },
  body: { color: palette.inkSoft, fontSize: 11.5, lineHeight: 17, textAlign: 'center', marginTop: 7 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 },
  stepBtn: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  ageInput: { width: 84, height: 50, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: palette.coral, textAlign: 'center', color: palette.ink, fontSize: 22, fontWeight: '900' },
  btnShadow: { width: '100%', marginTop: 20, ...shadow.coral },
  saveBtn: { height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  saveBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  laterBtn: { paddingVertical: 12, paddingHorizontal: 16 },
  laterText: { color: palette.inkMuted, fontSize: 11, fontWeight: '800' },
});
