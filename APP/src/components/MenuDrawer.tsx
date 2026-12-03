import React from 'react';
import { Modal, StyleSheet } from 'react-native';
import { ScrollView, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { Ionicons } from './ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BloomLogo from './BloomLogo';
import { palette, shadow } from '../constants/theme';

export type MenuDestination =
  | 'dating'
  | 'suggestions'
  | 'mailbox'
  | 'nearby'
  | 'wallet'
  | 'liked'
  | 'history'
  | 'review'
  | 'creator'
  | 'creator_verification'
  | 'creator_criteria'
  | 'creator_mailbox'
  | 'creator_kyc'
  | 'creator_wallet'
  | 'creator_eligibility'
  | 'creator_restriction'
  | 'creator_subscription'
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
  pro?: boolean;
  creatorBadge?: boolean;
}

// Base User Mode items — Coins & Vouchers and Creator Mailbox removed from standard sidebar
const userModeItems: MenuItem[] = [
  { key: 'dating', title: 'Dating Cards', icon: 'heart-outline' },
  { key: 'suggestions', title: 'Find a Friend', icon: 'person-add-outline' },
  { key: 'mailbox', title: 'Mail Box', icon: 'mail-outline' },
  { key: 'nearby', title: 'Nearby Friends', icon: 'location-outline' },
  { key: 'liked', title: 'Liked', icon: 'heart-circle-outline' },
  { key: 'history', title: 'Matching History', icon: 'time-outline', pro: true },
  { key: 'review', title: 'Review', icon: 'star-outline' },
  { key: 'creator', title: 'Become a Creator & Earn', icon: 'sparkles-outline' },
  { key: 'settings', title: 'Settings', icon: 'settings-outline' },
];

// Additional items shown inside the sidebar when Creator Mode is turned ON
const creatorModeExtraItems: MenuItem[] = [
  { key: 'creator_verification', title: 'Content Verification', icon: 'shield-checkmark-outline', creatorBadge: true },
  { key: 'creator_criteria', title: 'Criteria', icon: 'list-outline', creatorBadge: true },
  { key: 'creator_mailbox', title: 'Mailbox', icon: 'mail-unread-outline', creatorBadge: true },
  { key: 'creator_kyc', title: 'KYC', icon: 'card-outline', creatorBadge: true },
  { key: 'creator_wallet', title: 'Wallet', icon: 'wallet-outline', creatorBadge: true },
  { key: 'creator_eligibility', title: 'Paytm / Payout Eligibility', icon: 'cash-outline', creatorBadge: true },
  { key: 'creator_restriction', title: 'Restriction', icon: 'alert-circle-outline', creatorBadge: true },
  { key: 'creator_subscription', title: 'Subscription', icon: 'diamond-outline', creatorBadge: true },
];

export default function MenuDrawer({
  visible,
  creatorMode = false,
  unreadGeneralMail = 0,
  unreadCreatorMail = 0,
  onToggleCreatorMode,
  onClose,
  onNavigate,
}: {
  visible: boolean;
  creatorMode?: boolean;
  premium?: boolean;
  points?: number;
  coins?: number;
  unreadGeneralMail?: number;
  unreadCreatorMail?: number;
  onToggleCreatorMode?: (next: boolean) => void;
  onClose: () => void;
  onNavigate: (destination: MenuDestination) => void;
}) {
  const insets = useSafeAreaInsets();
  const creatorToolsIndex = userModeItems.length - 1;
  const displayedItems = creatorMode
    ? [...userModeItems.slice(0, creatorToolsIndex), ...creatorModeExtraItems, userModeItems[creatorToolsIndex]]
    : userModeItems;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.drawer, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.head}>
            <BloomLogo compact />
            <TouchableOpacity accessibilityLabel="Close menu" onPress={onClose} style={styles.close}>
              <Ionicons name="close" size={20} color={palette.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.items} showsVerticalScrollIndicator={false}>
            {displayedItems.map((item, idx) => {
              const unreadCount = item.key === 'mailbox' ? unreadGeneralMail : item.key === 'creator_mailbox' ? unreadCreatorMail : 0;
              const isCreatorSectionStart = creatorMode && idx === creatorToolsIndex;
              return (
                <React.Fragment key={item.key}>
                  {isCreatorSectionStart && (
                    <View style={styles.creatorDivider}>
                      <Ionicons name="sparkles" size={11} color={palette.violet} />
                      <Text style={styles.creatorDividerText}>CREATOR TOOLS</Text>
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() => { onClose(); onNavigate(item.key); }}
                    style={styles.item}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.itemIcon, item.creatorBadge && styles.creatorIcon, item.pro && styles.proIcon]}>
                      <Ionicons
                        name={item.icon}
                        size={17}
                        color={item.creatorBadge ? palette.violet : item.pro ? palette.gold : palette.coral}
                      />
                    </View>
                    <View style={styles.titleWrap}>
                      <Text style={styles.itemTitle} numberOfLines={1}>{item.title}</Text>
                      {item.pro && (
                        <View style={styles.proPill}>
                          <Ionicons name="diamond" size={8} color="#8F6A21" />
                          <Text style={styles.proPillText}>PRO</Text>
                        </View>
                      )}
                      {item.creatorBadge && (
                        <View style={styles.creatorPill}>
                          <Text style={styles.creatorPillText}>CREATOR</Text>
                        </View>
                      )}
                    </View>
                    {unreadCount > 0 ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadText}>{unreadCount}</Text>
                      </View>
                    ) : (
                      <Ionicons name="chevron-forward" size={15} color={palette.inkMuted} />
                    )}
                  </TouchableOpacity>
                </React.Fragment>
              );
            })}
          </ScrollView>

          {/* Bottom User Mode (default) <-> Creator Mode Switch */}
          <View style={styles.modeFooter}>
            <Text style={styles.modeLabel}>APP MODE</Text>
            <View style={styles.modeSwitchWrap} accessibilityRole="tablist">
              <TouchableOpacity
                accessibilityRole="tab"
                accessibilityState={{ selected: !creatorMode }}
                onPress={() => onToggleCreatorMode?.(false)}
                activeOpacity={0.85}
                style={[styles.modeOption, !creatorMode && styles.modeOptionActive]}
              >
                <Ionicons name="person" size={14} color={!creatorMode ? '#FFFFFF' : palette.inkSoft} />
                <Text style={[styles.modeText, !creatorMode && styles.modeTextActive]}>User Mode</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="tab"
                accessibilityState={{ selected: creatorMode }}
                onPress={() => onToggleCreatorMode?.(true)}
                activeOpacity={0.85}
                style={[styles.modeOption, creatorMode && styles.modeOptionCreatorActive]}
              >
                <Ionicons name="sparkles" size={14} color={creatorMode ? '#FFFFFF' : palette.violet} />
                <Text style={[styles.modeText, creatorMode && styles.modeTextActive]}>Creator Mode</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(25,8,15,0.6)' },
  drawer: { width: '72%', maxWidth: 310, height: '92%', alignSelf: 'center', backgroundColor: palette.canvas, paddingHorizontal: 15, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 44 },
  close: { width: 35, height: 35, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderWidth: 1, borderColor: palette.line },
  scroll: { flexGrow: 0, flexShrink: 1 },
  items: { paddingBottom: 6 },
  item: { minHeight: 39, flexDirection: 'row', gap: 10, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.line, paddingVertical: 4 },
  itemIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  creatorIcon: { backgroundColor: palette.violetSoft },
  proIcon: { backgroundColor: palette.goldSoft },
  titleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '800', flexShrink: 1 },
  proPill: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: palette.goldSoft, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6 },
  proPillText: { color: '#8F6A21', fontSize: 6.5, fontWeight: '900' },
  creatorPill: { backgroundColor: palette.violetSoft, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6 },
  creatorPillText: { color: palette.violet, fontSize: 6.5, fontWeight: '900' },
  unreadBadge: { minWidth: 19, height: 19, borderRadius: 10, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  unreadText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900' },
  creatorDivider: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingTop: 12, paddingBottom: 4 },
  creatorDividerText: { color: palette.violet, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  modeFooter: { paddingTop: 12, marginTop: 8, borderTopWidth: 1, borderTopColor: palette.line },
  modeLabel: { color: palette.inkMuted, fontSize: 8, fontWeight: '900', letterSpacing: 1, marginBottom: 6 },
  modeSwitchWrap: { flexDirection: 'row', backgroundColor: palette.surfaceAlt, borderRadius: 15, padding: 3, gap: 4, borderWidth: 1, borderColor: palette.line },
  modeOption: { flex: 1, height: 36, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  modeOptionActive: { backgroundColor: palette.coral },
  modeOptionCreatorActive: { backgroundColor: palette.violet },
  modeText: { color: palette.inkSoft, fontSize: 10.5, fontWeight: '800' },
  modeTextActive: { color: '#FFFFFF', fontWeight: '900' },
});
