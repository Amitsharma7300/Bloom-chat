import React, { useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, ScrollView, Text, TextInput, TouchableOpacity, View } from './ThemedPrimitives';
import KeyboardSafeView from './KeyboardSafeView';
import { palette } from '../constants/theme';
import { useKeyboard } from '../lib/useKeyboard';
import * as api from '../lib/api';

export const REPORT_CATEGORIES: { key: string; label: string; desc: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'Sexual Harassment', label: 'Sexual Harassment', desc: 'Unwanted sexual advances, explicit content, or coercion', icon: 'warning-outline' },
  { key: 'Pretending to Be Someone Else (Impersonation)', label: 'Pretending to Be Someone Else', desc: 'Impersonating another person, celebrity, or creator', icon: 'person-remove-outline' },
  { key: 'Underage User / Age Violation', label: 'Underage User / Age Violation', desc: 'User appears to be under 18 years old', icon: 'alert-circle-outline' },
  { key: 'Fake Profile', label: 'Fake Profile', desc: 'Bot, catfishing, or misleading profile details', icon: 'people-outline' },
  { key: 'Inappropriate or Offensive Content', label: 'Inappropriate or Offensive Content', desc: 'Nudity, hate speech, graphic or violent material', icon: 'eye-off-outline' },
  { key: 'Bullying or Harassment', label: 'Bullying or Harassment', desc: 'Threats, stalking, insults, or repeated abuse', icon: 'shield-outline' },
  { key: 'Spam or Scam', label: 'Spam or Scam', desc: 'Phishing links, money scams, or unsolicited promotions', icon: 'mail-unread-outline' },
  { key: 'Other', label: 'Other', desc: 'Something else that violates Bloom safety guidelines', icon: 'ellipsis-horizontal-circle-outline' },
];

interface Props {
  visible: boolean;
  reportedId: string;
  reportedName: string;
  conversationId?: string;
  onClose: () => void;
  onSubmitted?: (alsoBlocked: boolean) => void;
}

export default function ReportModal({ visible, reportedId, reportedName, conversationId, onClose, onSubmitted }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const [selected, setSelected] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelected(null);
      setDetails('');
      setAlsoBlock(true);
      setSubmitting(false);
    }
  }, [visible, reportedId]);

  const submit = async () => {
    if (!selected || submitting) return;
    setSubmitting(true);
    try {
      await api.reportUser(reportedId, conversationId, selected, {
        category: selected,
        details: details.trim(),
        alsoBlock,
      });
      Alert.alert(
        'Report submitted',
        alsoBlock
          ? `Thank you. ${reportedName} has been reported and blocked.`
          : `Thank you. Your report about ${reportedName} has been sent privately to our safety team.`
      );
      onSubmitted?.(alsoBlock);
      onClose();
    } catch (error) {
      Alert.alert('Could not submit report', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView style={styles.shade}>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: keyboard.visible ? 12 : insets.bottom + 18 }]}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>SAFETY & MODERATION</Text>
              <Text style={styles.title}>Report {reportedName}</Text>
              <Text style={styles.sub}>Your report is confidential. Select the reason that best describes the issue.</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={palette.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {REPORT_CATEGORIES.map((item) => {
              const active = selected === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  onPress={() => setSelected(item.key)}
                  activeOpacity={0.8}
                  style={[styles.row, active && styles.rowActive]}
                >
                  <View style={[styles.rowIcon, active && styles.rowIconActive]}>
                    <Ionicons name={item.icon} size={18} color={active ? '#FFFFFF' : palette.danger} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, active && styles.rowTitleActive]}>{item.label}</Text>
                    <Text style={styles.rowDesc}>{item.desc}</Text>
                  </View>
                  <View style={[styles.radio, active && styles.radioActive]}>
                    {active && <View style={styles.radioDot} />}
                  </View>
                </TouchableOpacity>
              );
            })}

            <Text style={styles.label}>ADDITIONAL DETAILS (OPTIONAL)</Text>
            <TextInput
              value={details}
              onChangeText={setDetails}
              placeholder="Share any context that helps our safety team review..."
              placeholderTextColor={palette.inkMuted}
              multiline
              maxLength={500}
              style={styles.input}
            />

            <TouchableOpacity onPress={() => setAlsoBlock(!alsoBlock)} style={styles.blockToggle} activeOpacity={0.8}>
              <View style={[styles.checkbox, alsoBlock && styles.checkboxActive]}>
                {alsoBlock && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.blockToggleTitle}>Also block {reportedName}</Text>
                <Text style={styles.blockToggleSub}>They won’t be able to match, message, or mail you. You can unblock anytime from Blocked Users.</Text>
              </View>
            </TouchableOpacity>
          </ScrollView>

          <TouchableOpacity
            disabled={!selected || submitting}
            onPress={() => { void submit(); }}
            style={[styles.submitBtn, (!selected || submitting) && styles.submitDisabled]}
          >
            <Ionicons name="flag" size={17} color="#FFFFFF" />
            <Text style={styles.submitText}>{submitting ? 'Submitting report...' : 'Submit Report'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardSafeView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(18,8,16,0.62)' },
  sheet: { maxHeight: '90%', backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  eyebrow: { color: palette.danger, fontSize: 8.5, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: palette.ink, fontSize: 20, fontWeight: '900', marginTop: 2 },
  sub: { color: palette.inkMuted, fontSize: 10, lineHeight: 14, marginTop: 3 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  list: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, marginBottom: 8 },
  rowActive: { borderColor: palette.danger, backgroundColor: '#FFE9ED' },
  rowIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#FFE9ED', alignItems: 'center', justifyContent: 'center' },
  rowIconActive: { backgroundColor: palette.danger },
  rowTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '900' },
  rowTitleActive: { color: palette.danger },
  rowDesc: { color: palette.inkMuted, fontSize: 9, marginTop: 2, lineHeight: 12 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: palette.inkMuted, alignItems: 'center', justifyContent: 'center' },
  radioActive: { borderColor: palette.danger },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.danger },
  label: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.9, marginTop: 10, marginBottom: 6 },
  input: { minHeight: 74, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, padding: 12, color: palette.ink, fontSize: 11.5, textAlignVertical: 'top' },
  blockToggle: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 16, backgroundColor: palette.surfaceAlt, marginTop: 12, marginBottom: 10 },
  checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: palette.inkMuted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  checkboxActive: { backgroundColor: palette.danger, borderColor: palette.danger },
  blockToggleTitle: { color: palette.ink, fontSize: 11, fontWeight: '900' },
  blockToggleSub: { color: palette.inkMuted, fontSize: 9, lineHeight: 13, marginTop: 2 },
  submitBtn: { height: 50, borderRadius: 25, backgroundColor: palette.danger, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10 },
  submitDisabled: { opacity: 0.45 },
  submitText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
});
