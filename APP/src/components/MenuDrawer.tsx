import React from 'react';
import { Modal, StyleSheet } from 'react-native';
import { ScrollView, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { Ionicons } from './ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BloomLogo from './BloomLogo';
import { palette, shadow } from '../constants/theme';

export type MenuDestination =
  | 'content_verification' | 'criteria' | 'kyc' | 'paytm_eligibility' | 'restrictions' | 'subscription'
  | 'dating'
  | 'suggestions'
  | 'mailbox'
  | 'nearby'
  | 'wallet'
  | 'liked'
  | 'history'
  | 'review'
  | 'creator'
  | 'creator_mailbox'
  | 'settings'
  | 'friends'
  | 'chats'
  | 'search'
  | 'profile'
  | 'blocked'
  | 'faqs';

interface MenuItem {
  key: MenuDestination;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
}

// Sidebar menu — exact requested sequence
const items: MenuItem[] = [
  { key: 'dating', title: 'Dating Cards', icon: 'heart-outline' },
  { key: 'suggestions', title: 'Find a Friend', icon: 'person-add-outline' },
  { key: 'mailbox', title: 'Mailbox', icon: 'mail-outline' },
  { key: 'nearby', title: 'Nearby Friends', icon: 'location-outline' },
  { key: 'liked', title: 'Liked', icon: 'heart-circle-outline' },
  { key: 'history', title: 'Matching History', icon: 'time-outline' },
  { key: 'review', title: 'Review', icon: 'star-outline' },
  { key: 'settings', title: 'Settings', icon: 'settings-outline' },
];
const creatorItems: MenuItem[] = [
  { key: 'content_verification', title: 'Content Verification', icon: 'shield-checkmark-outline' },
  { key: 'kyc', title: 'KYC', icon: 'id-card-outline' },
  { key: 'wallet', title: 'Wallet', icon: 'wallet-outline' },
  { key: 'paytm_eligibility', title: 'Paytm Eligibility', icon: 'checkmark-circle-outline' },
];

export default function MenuDrawer({
  visible,
  mode = 'user',
  switching = false,
  onModeChange,
  unreadGeneralMail = 0,
  unreadCreatorMail = 0,
  onClose,
  onNavigate,
}: {
  visible: boolean;
  mode?: 'user' | 'creator';
  switching?: boolean;
  onModeChange: (mode: 'user' | 'creator') => void;
  premium?: boolean;
  points?: number;
  coins?: number;
  unreadGeneralMail?: number;
  unreadCreatorMail?: number;
  onClose: () => void;
  onNavigate: (destination: MenuDestination) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.drawer, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 8 }]}>
          <View style={styles.head}>
            <BloomLogo compact />
            <TouchableOpacity accessibilityLabel="Close menu" onPress={onClose} style={styles.close}>
              <Ionicons name="close" size={21} color={palette.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.items} showsVerticalScrollIndicator={false}>
            {[...items.filter(item => mode !== 'creator' || (item.key !== 'nearby' && item.key !== 'liked')), ...(mode === 'creator' ? creatorItems : [{ key: 'creator' as const, title: 'Become a Creator and Earn', icon: 'sparkles-outline' as const }])].map((item) => {
              const unreadCount = item.key === 'mailbox' ? unreadGeneralMail + (mode === 'creator' ? unreadCreatorMail : 0) : 0;
              return (
                <TouchableOpacity
                  key={item.key}
                  onPress={() => { onClose(); onNavigate(item.key); }}
                  style={styles.item}
                  activeOpacity={0.75}
                >
                  <View style={styles.itemIcon}>
                    <Ionicons
                      name={item.icon}
                      size={19}
                      color={palette.coral}
                    />
                  </View>
                  <View style={styles.itemLabel}>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                  </View>
                  <View style={styles.itemTrailing}>
                    {unreadCount > 0 && (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadText}>{unreadCount}</Text>
                      </View>
                    )}
                    <View style={styles.arrowColumn}>
                      <Ionicons name="chevron-forward" size={17} color={palette.inkMuted} />
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 6, paddingTop: 8 }}>
            {(['user', 'creator'] as const).map(value => (
              <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{ selected: mode === value, disabled: switching }} disabled={switching} onPress={() => onModeChange(value)} style={{ flex: 1, paddingVertical: 12, borderRadius: 14, alignItems: 'center', backgroundColor: mode === value ? palette.coralSoft : palette.surfaceAlt }}>
                <Text style={{ color: palette.ink, fontSize: 11, fontWeight: '800' }}>{value === 'user' ? 'User Mode' : 'Creator Mode'}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(25,8,15,0.6)' },
  drawer: { width: '76%', maxWidth: 320, height: '100%', alignSelf: 'stretch', backgroundColor: palette.canvas, paddingHorizontal: 14, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderWidth: 1, borderColor: palette.line },
  account: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.goldSoft, borderRadius: 18, padding: 12, marginTop: 14 },
  accountIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF' },
  accountTitle: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  accountSub: { color: palette.inkMuted, fontSize: 9, marginTop: 2, fontWeight: '700' },
  pro: { backgroundColor: palette.gold, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 4 },
  proText: { color: '#FFF', fontSize: 7.5, fontWeight: '900' },
  scroll: { flex: 1, marginTop: 36 },
  items: { paddingBottom: 12 },
  item: { minHeight: 46, flexDirection: 'row', gap: 10, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.line, paddingVertical: 6 },
  itemIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  creatorIcon: { backgroundColor: palette.violetSoft },
  proIcon: { backgroundColor: palette.goldSoft },
  itemLabel: { flex: 1 },
  itemTrailing: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  arrowColumn: { width: 38, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '900', flexShrink: 1 },
  itemDetail: { color: palette.inkMuted, fontSize: 8.5, marginTop: 2 },
  proPill: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: palette.goldSoft, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6 },
  proPillText: { color: '#8F6A21', fontSize: 7, fontWeight: '900' },
  creatorPill: { backgroundColor: palette.violetSoft, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6 },
  creatorPillText: { color: palette.violet, fontSize: 7, fontWeight: '900' },
  unreadBadge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  unreadText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' },
  safe: { flexDirection: 'row', gap: 7, alignItems: 'center', padding: 10, borderRadius: 14, backgroundColor: palette.mintSoft, marginTop: 8 },
  safeText: { color: '#477767', fontSize: 8.5, flex: 1, fontWeight: '700' },
});
