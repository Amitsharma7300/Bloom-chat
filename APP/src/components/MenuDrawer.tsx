import React from 'react';
import { Modal, StyleSheet } from 'react-native';
import { ScrollView, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { Ionicons } from './ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BloomLogo from './BloomLogo';
import { palette, shadow } from '../constants/theme';

export type MenuDestination =
  | 'creator'
  | 'wallet'
  | 'profile'
  | 'mailbox'
  | 'creator_mailbox'
  | 'friends'
  | 'chats'
  | 'search'
  | 'suggestions'
  | 'nearby'
  | 'dating'
  | 'history'
  | 'blocked'
  | 'faqs'
  | 'settings';

interface MenuItem {
  key: MenuDestination;
  title: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
  pro?: boolean;
  creatorBadge?: boolean;
}

const items: MenuItem[] = [
  { key: 'creator', title: 'Become a Creator & Earn', detail: 'Verify profile, earn & withdraw Coins', icon: 'sparkles-outline' },
  { key: 'wallet', title: 'Coins, Vouchers & Trade', detail: 'Buy, send, redeem & view ₹ ledger', icon: 'wallet-outline' },
  { key: 'profile', title: 'My Bloom ID & Profile', detail: 'Location, origin flag & account details', icon: 'finger-print-outline' },
  { key: 'mailbox', title: 'Mailbox', detail: 'General personal messages', icon: 'mail-outline' },
  { key: 'creator_mailbox', title: 'Creator Mailbox', detail: 'Separate inbox for creator messages', icon: 'mail-unread-outline', creatorBadge: true },
  { key: 'friends', title: 'Friends List', detail: 'People you added', icon: 'people-outline' },
  { key: 'chats', title: 'Chats & Messages', detail: 'Continue conversations', icon: 'chatbubbles-outline' },
  { key: 'search', title: 'Search & Explore', detail: 'Find people and interests', icon: 'search-outline' },
  { key: 'suggestions', title: 'Add New Friend', detail: 'Discover new connections', icon: 'person-add-outline' },
  { key: 'nearby', title: 'Find People Nearby', detail: 'Discover people around your location', icon: 'location-outline' },
  { key: 'dating', title: 'Dating Cards', detail: 'Daily refreshed profile suggestions', icon: 'heart-outline' },
  { key: 'history', title: 'Match History', detail: 'View all previous matches', icon: 'time-outline', pro: true },
  { key: 'blocked', title: 'Blocked Users', detail: 'Manage & unblock blocked accounts', icon: 'ban-outline' },
  { key: 'faqs', title: 'FAQs & Help', detail: 'Common questions and answers', icon: 'help-circle-outline' },
  { key: 'settings', title: 'Settings', detail: 'Privacy, theme, location & controls', icon: 'settings-outline' },
];

export default function MenuDrawer({
  visible,
  premium,
  points,
  coins = 0,
  unreadGeneralMail = 0,
  unreadCreatorMail = 0,
  onClose,
  onNavigate,
}: {
  visible: boolean;
  premium: boolean;
  points: number;
  coins?: number;
  unreadGeneralMail?: number;
  unreadCreatorMail?: number;
  onClose: () => void;
  onNavigate: (destination: MenuDestination) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.drawer, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.head}>
            <BloomLogo compact />
            <TouchableOpacity onPress={onClose} style={styles.close}>
              <Ionicons name="close" size={21} color={palette.ink} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => { onClose(); onNavigate('wallet'); }}
            activeOpacity={0.85}
            style={styles.account}
          >
            <View style={styles.accountIcon}>
              <Ionicons name={premium ? 'diamond' : 'wallet'} size={21} color={premium ? palette.gold : palette.coral} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.accountTitle}>{premium ? 'Bloom Premium' : 'Bloom Free'}</Text>
              <Text style={styles.accountSub}>{coins} Coins (₹{coins}) · {points} pts</Text>
            </View>
            {premium && (
              <View style={styles.pro}>
                <Text style={styles.proText}>PRO</Text>
              </View>
            )}
          </TouchableOpacity>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.items} showsVerticalScrollIndicator={false}>
            {items.map((item) => {
              const unreadCount = item.key === 'mailbox' ? unreadGeneralMail : item.key === 'creator_mailbox' ? unreadCreatorMail : 0;
              return (
                <TouchableOpacity
                  key={item.key}
                  onPress={() => { onClose(); onNavigate(item.key); }}
                  style={styles.item}
                  activeOpacity={0.75}
                >
                  <View style={[styles.itemIcon, item.creatorBadge && styles.creatorIcon, item.pro && styles.proIcon]}>
                    <Ionicons
                      name={item.icon}
                      size={19}
                      color={item.creatorBadge ? palette.violet : item.pro ? palette.gold : palette.coral}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.titleRow}>
                      <Text style={styles.itemTitle}>{item.title}</Text>
                      {item.pro && (
                        <View style={styles.proPill}>
                          <Ionicons name="diamond" size={9} color="#8F6A21" />
                          <Text style={styles.proPillText}>PRO</Text>
                        </View>
                      )}
                      {item.creatorBadge && (
                        <View style={styles.creatorPill}>
                          <Text style={styles.creatorPillText}>CREATOR</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.itemDetail}>{item.detail}</Text>
                  </View>
                  {unreadCount > 0 ? (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadText}>{unreadCount}</Text>
                    </View>
                  ) : (
                    <Ionicons name="chevron-forward" size={17} color={palette.inkMuted} />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.safe}>
            <Ionicons name="shield-checkmark" size={18} color={palette.mint} />
            <Text style={styles.safeText}>Screenshot protection & safety tools are active.</Text>
          </View>
        </View>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, flexDirection: 'row', backgroundColor: 'rgba(25,8,15,0.6)' },
  drawer: { width: '85%', maxWidth: 390, backgroundColor: palette.canvas, paddingHorizontal: 16, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderWidth: 1, borderColor: palette.line },
  account: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.goldSoft, borderRadius: 18, padding: 12, marginTop: 14 },
  accountIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF' },
  accountTitle: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  accountSub: { color: palette.inkMuted, fontSize: 9, marginTop: 2, fontWeight: '700' },
  pro: { backgroundColor: palette.gold, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 4 },
  proText: { color: '#FFF', fontSize: 7.5, fontWeight: '900' },
  scroll: { flex: 1, marginTop: 10 },
  items: { paddingBottom: 12 },
  item: { minHeight: 58, flexDirection: 'row', gap: 10, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.line, paddingVertical: 6 },
  itemIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  creatorIcon: { backgroundColor: palette.violetSoft },
  proIcon: { backgroundColor: palette.goldSoft },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '900' },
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
