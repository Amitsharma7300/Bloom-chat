import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, shadow } from '../constants/theme';
import LegalSheet, { LegalSection } from '../components/LegalSheet';
import { loadGenderDoNotAsk, saveGenderDoNotAsk } from '../lib/registration';
import { saveScreenProtectionEnabled, useScreenProtectionState } from '../lib/screenProtection';

interface Props {
  creatorMode?: boolean;
  onOpenCreatorSetting: (section: 'criteria' | 'restrictions' | 'subscription') => void;
  onBack: () => void;
  onRestart: () => Promise<void>;
  onOpenProfile: () => void;
  onOpenLiked: () => void;
  onOpenBlocked: () => void;
  onOpenFaq: () => void;
  theme: 'light' | 'dark';
  fontScale: number;
  locationConsent: boolean;
  onToggleLocationConsent: (consent: boolean) => Promise<void>;
  onPreferences: (value: { theme?: 'light' | 'dark'; fontScale?: number }) => Promise<void>;
}

export default function SettingsScreen({
  creatorMode = false,
  onOpenCreatorSetting,
  onBack,
  onRestart,
  onOpenProfile,
  onOpenLiked,
  onOpenBlocked,
  onOpenFaq,
  theme,
  fontScale,
  locationConsent,
  onToggleLocationConsent,
  onPreferences,
}: Props) {
  const insets = useSafeAreaInsets();
  const [legalSection, setLegalSection] = useState<LegalSection | null>(null);
  const [skipGenderPrompt, setSkipGenderPrompt] = useState(false);
  const [systemOpen, setSystemOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const resetInProgress = useRef(false);
  const screenProtectionOn = useScreenProtectionState();

  const confirmReset = () => {
    if (resetInProgress.current) return;
    Alert.alert('Reset anonymous profile?', 'Permanently delete your profile, chats, friends, requests, mail and Creator data. Your coins and Premium access will be lost. The app will close; next time you open it, you will start again. Store subscriptions must be cancelled separately.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete & exit', style: 'destructive', onPress: () => {
        if (resetInProgress.current) return;
        resetInProgress.current = true;
        setResetting(true);
        void onRestart().catch((error) => {
          resetInProgress.current = false;
          setResetting(false);
          Alert.alert('Reset not completed', error instanceof Error ? error.message : 'Check your connection and try again.');
        });
      } },
    ]);
  };

  useEffect(() => {
    void loadGenderDoNotAsk().then(setSkipGenderPrompt).catch(() => {});
  }, []);

  const toggleSkipGender = async () => {
    const next = !skipGenderPrompt;
    setSkipGenderPrompt(next);
    await saveGenderDoNotAsk(next);
  };

  const toggleScreenProtection = async () => {
    await saveScreenProtectionEnabled(!screenProtectionOn);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 10 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.back}>
          <Ionicons name="arrow-back" size={21} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>YOUR BLOOM SPACE</Text>
          <Text style={styles.title}>Settings</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={['#391021', '#761B3B', '#9B294B']} style={styles.hero}>
          <View style={styles.heroOrb} />
          <View style={styles.heroIcon}>
            <Ionicons name="shield-checkmark" size={25} color="#FFFFFF" />
          </View>
          <Text style={styles.heroTitle}>Your space, your pace.</Text>
          <Text style={styles.heroBody}>
            Manage your Bloom ID & profile, liked list, blocked users, location privacy, and FAQs anytime.
          </Text>
        </LinearGradient>

        <Text style={styles.sectionTitle}>Account, Safety & Help</Text>
        <View style={styles.card}>
          <ActionRow icon="finger-print-outline" title="Bloom ID & Profile" subtitle="Edit profile, origin flag & private Bloom ID" onPress={onOpenProfile} />
          <ActionRow icon="heart-outline" title="Like / Liked List" subtitle="View profiles you liked and mutual likes" onPress={onOpenLiked} />
          <ActionRow icon="ban-outline" title="Block List" subtitle="View blocked accounts and unblock anytime" onPress={onOpenBlocked} />
          <ActionRow icon="help-circle-outline" title="FAQs" subtitle="Answers on calls, coins, mailboxes & Premium" onPress={onOpenFaq} />
          <TouchableOpacity
            onPress={() => { void onToggleLocationConsent(!locationConsent).catch((err) => Alert.alert('Could not update', String(err))); }}
            style={styles.preferenceRow}
          >
            <View style={styles.rowIcon}>
              <Ionicons name="location-outline" size={20} color={palette.coral} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Exact Location Consent</Text>
              <Text style={styles.rowSubtitle}>Allow Premium members to see your location details</Text>
            </View>
            <View style={[styles.togglePill, locationConsent && styles.togglePillOn]}>
              <Text style={[styles.toggleText, locationConsent && { color: '#FFFFFF' }]}>{locationConsent ? 'ON' : 'OFF'}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { void toggleSkipGender(); }} style={[styles.preferenceRow, styles.lastRow]}>
            <View style={styles.rowIcon}>
              <Ionicons name="checkbox-outline" size={20} color={palette.violet} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Skip Gender Prompt on Launch</Text>
              <Text style={styles.rowSubtitle}>Do not ask Male / Female again when reopening Bloom</Text>
            </View>
            <View style={[styles.togglePill, skipGenderPrompt && styles.togglePillOn]}>
              <Text style={[styles.toggleText, skipGenderPrompt && { color: '#FFFFFF' }]}>{skipGenderPrompt ? 'ON' : 'OFF'}</Text>
            </View>
          </TouchableOpacity>
        </View>

        {creatorMode && <>
          <Text style={styles.sectionTitle}>Creator Settings</Text>
          <View style={styles.card}>
            <ActionRow icon="list-outline" title="Criteria" subtitle="View creator requirements" onPress={() => onOpenCreatorSetting('criteria')} />
            <ActionRow icon="lock-closed-outline" title="Restrictions" subtitle="View creator access and earning rules" onPress={() => onOpenCreatorSetting('restrictions')} />
            <ActionRow icon="diamond-outline" title="Subscription" subtitle="View your subscription and available options" onPress={() => onOpenCreatorSetting('subscription')} last />
          </View>
        </>}

        <Text style={styles.sectionTitle}>Legal & Privacy</Text>
        <View style={styles.card}>
          <ActionRow icon="lock-closed-outline" title="Privacy Policy" subtitle="See what information Bloom uses" onPress={() => setLegalSection('privacy')} />
          <ActionRow icon="document-text-outline" title="Terms & Conditions" subtitle="Read the community agreement" onPress={() => setLegalSection('terms')} last />
        </View>

        <Text style={styles.sectionTitle}>Appearance</Text>
        <View style={styles.card}>
          <View style={styles.preferenceRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Theme</Text>
              <Text style={styles.rowSubtitle}>Choose light or dark mode</Text>
            </View>
            {(['light', 'dark'] as const).map((choice) => (
              <TouchableOpacity
                key={choice}
                accessibilityRole="button"
                accessibilityState={{ selected: theme === choice }}
                onPress={() => { void onPreferences({ theme: choice }).catch((error) => Alert.alert('Could not save theme', String(error))); }}
                style={[styles.choice, theme === choice && styles.selectedChoice]}
              >
                <Text style={[styles.choiceText, theme === choice && styles.selectedChoiceText]}>
                  {choice === 'light' ? 'Light' : 'Dark'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={[styles.preferenceRow, styles.lastRow]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Text size</Text>
              <Text style={styles.rowSubtitle}>{Math.round(fontScale * 100)}% of standard size</Text>
            </View>
            <TouchableOpacity
              accessibilityLabel="Decrease text size"
              disabled={fontScale <= 0.8}
              onPress={() => { void onPreferences({ fontScale: Math.max(0.8, Math.round((fontScale - 0.1) * 10) / 10) }).catch((error) => Alert.alert('Could not save text size', String(error))); }}
              style={styles.sizeButton}
            >
              <Ionicons name="remove" size={18} color={palette.coral} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Increase text size"
              disabled={fontScale >= 1.5}
              onPress={() => { void onPreferences({ fontScale: Math.min(1.5, Math.round((fontScale + 0.1) * 10) / 10) }).catch((error) => Alert.alert('Could not save text size', String(error))); }}
              style={styles.sizeButton}
            >
              <Ionicons name="add" size={18} color={palette.coral} />
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Your anonymous profile</Text>
        <View style={styles.accountCard}>
          <View style={styles.accountIcon}>
            <Ionicons name="color-palette-outline" size={22} color={palette.coral} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.accountTitle}>Made to feel like you</Text>
            <Text style={styles.accountBody}>Bloom uses a cartoon avatar and private ID. You do not need to upload a real photo.</Text>
          </View>
        </View>
        <TouchableOpacity accessibilityRole="button" disabled={resetting} onPress={confirmReset} style={styles.reset}>
          <Ionicons name="refresh-outline" size={19} color={palette.danger} />
          <Text style={styles.resetText}>{resetting ? 'Deleting profile…' : 'Reset anonymous profile'}</Text>
        </TouchableOpacity>
        <Text style={styles.resetHint}>Permanently deletes your profile and its data, then closes the app. Open Bloom again to start fresh.</Text>
        <Text style={styles.version}>Bloom 1.1</Text>

        {/* Deeply nested Advanced System control (hidden by default) */}
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => {
            setSystemOpen((prev) => {
              if (prev) setDiagnosticsOpen(false);
              return !prev;
            });
          }}
          style={styles.deepTrigger}
        >
          <Text style={styles.deepTriggerText}>System &amp; build details</Text>
          <Ionicons name={systemOpen ? 'chevron-up' : 'chevron-down'} size={14} color={palette.inkMuted} />
        </TouchableOpacity>

        {systemOpen && (
          <View style={styles.deepBox}>
            <Text style={styles.deepMeta}>Build 1.1.0 · Private session runtime</Text>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setDiagnosticsOpen((prev) => !prev)}
              style={styles.deepSubTrigger}
            >
              <Text style={styles.deepSubTriggerText}>Advanced display controls</Text>
              <Ionicons name={diagnosticsOpen ? 'chevron-up' : 'chevron-down'} size={14} color={palette.inkMuted} />
            </TouchableOpacity>

            {diagnosticsOpen && (
              <TouchableOpacity
                accessibilityRole="switch"
                accessibilityState={{ checked: screenProtectionOn }}
                onPress={() => { void toggleScreenProtection(); }}
                style={styles.deepToggleRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.deepToggleTitle}>Screenshot Protection</Text>
                  <Text style={styles.deepToggleSub}>Control capture guard for this device</Text>
                </View>
                <View style={[styles.togglePill, screenProtectionOn && styles.togglePillOn]}>
                  <Text style={[styles.toggleText, screenProtectionOn && { color: '#FFFFFF' }]}>
                    {screenProtectionOn ? 'ON' : 'OFF'}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          </View>
        )}
      </ScrollView>
      <LegalSheet section={legalSection} onClose={() => setLegalSection(null)} />
    </View>
  );
}

function ActionRow({ icon, title, subtitle, onPress, last = false }: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; onPress: () => void; last?: boolean }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={[styles.row, last && styles.lastRow]}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={20} color={palette.coral} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.inkMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 28, fontWeight: '900', letterSpacing: -0.8, marginTop: 2 },
  content: { paddingHorizontal: 18, paddingTop: 21, paddingBottom: 32 },
  hero: { minHeight: 184, borderRadius: 27, padding: 22, overflow: 'hidden', ...shadow.card },
  heroOrb: { position: 'absolute', width: 180, height: 180, right: -45, top: -50, borderRadius: 90, borderWidth: 31, borderColor: 'rgba(255,255,255,0.07)' },
  heroIcon: { width: 43, height: 43, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', letterSpacing: -0.6, marginTop: 14 },
  heroBody: { color: 'rgba(255,255,255,0.78)', fontSize: 11.5, lineHeight: 17, marginTop: 6, maxWidth: 300 },
  sectionTitle: { color: palette.ink, fontSize: 16, fontWeight: '900', marginTop: 24, marginBottom: 11 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 23, borderWidth: 1, borderColor: palette.line, overflow: 'hidden' },
  row: { minHeight: 70, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: palette.line },
  lastRow: { borderBottomWidth: 0 },
  rowIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  rowSubtitle: { color: palette.inkMuted, fontSize: 9.5, marginTop: 3 },
  activeBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: palette.mintSoft },
  activeBadgeText: { color: '#285F4E', fontSize: 9.5, fontWeight: '900' },
  togglePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: palette.surfaceAlt },
  togglePillOn: { backgroundColor: palette.coral },
  toggleText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '900' },
  accountCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: palette.mintSoft, borderRadius: 22, padding: 16 },
  accountIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  accountTitle: { color: '#285F4E', fontSize: 12, fontWeight: '900' },
  accountBody: { color: '#567D70', fontSize: 10, lineHeight: 15, marginTop: 4 },
  reset: { height: 52, borderRadius: 20, marginTop: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: '#FBE8ED' },
  resetText: { color: palette.danger, fontSize: 12, fontWeight: '900' },
  resetHint: { color: palette.inkMuted, fontSize: 9.5, lineHeight: 14, textAlign: 'center', marginTop: 9, paddingHorizontal: 18 },
  version: { color: palette.inkMuted, fontSize: 9, fontWeight: '700', textAlign: 'center', marginTop: 24 },
  preferenceRow: { minHeight: 70, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: palette.line, paddingVertical: 10 },
  choice: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 14, backgroundColor: palette.surfaceAlt },
  selectedChoice: { backgroundColor: palette.coral },
  choiceText: { color: palette.inkSoft, fontSize: 10, fontWeight: '800' },
  selectedChoiceText: { color: '#FFFFFF' },
  sizeButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  deepTrigger: { marginTop: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, opacity: 0.72 },
  deepTriggerText: { color: palette.inkMuted, fontSize: 9.5, fontWeight: '700' },
  deepBox: { marginTop: 4, borderRadius: 16, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line, padding: 12, gap: 8 },
  deepMeta: { color: palette.inkMuted, fontSize: 9, textAlign: 'center' },
  deepSubTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, paddingHorizontal: 6, borderTopWidth: 1, borderTopColor: palette.line },
  deepSubTriggerText: { color: palette.inkSoft, fontSize: 10, fontWeight: '700' },
  deepToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, paddingHorizontal: 6, borderTopWidth: 1, borderTopColor: palette.line },
  deepToggleTitle: { color: palette.ink, fontSize: 11, fontWeight: '800' },
  deepToggleSub: { color: palette.inkMuted, fontSize: 9, marginTop: 2 },
});
