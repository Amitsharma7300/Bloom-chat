import { useLiveRefresh } from '../lib/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import { palette } from '../constants/theme';
import { flagForCountry } from '../lib/location';
import { useScreenProtection } from '../lib/screenProtection';
import * as api from '../lib/api';
import type { LikedPerson, Partner } from '../types/chat';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  initialTab?: LikedTab;
  premium: boolean;
  approvedFriendIds: string[];
  outgoingRequests: string[];
  onBack: () => void;
  onAddFriend: (partner: Partner) => void | Promise<void>;
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onBlock: (partner: Partner) => void | Promise<void>;
  onUpgradePremium: () => void;
  onCoinsSent?: () => void;
}

type LikedTab = 'sent' | 'received' | 'mutual';

export default function LikedScreen({
  initialTab = 'sent',
  premium,
  approvedFriendIds,
  outgoingRequests,
  onBack,
  onAddFriend,
  onOpenChat,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  useScreenProtection('liked-screen', true);

  const [tab, setTab] = useState<LikedTab>(initialTab);
  const [sent, setSent] = useState<LikedPerson[]>([]);
  const [received, setReceived] = useState<LikedPerson[]>([]);
  const [mutual, setMutual] = useState<LikedPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Partner | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.getLikes();
      setSent(data.sent);
      setReceived(data.received);
      setMutual(data.mutual);
    } catch (error) {
      if (!silent) Alert.alert('Could not load Liked list', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useLiveRefresh(() => load(true));

  useEffect(() => { void load(); }, [load]);

  const handleUnlike = (person: LikedPerson) => {
    Alert.alert(`Remove ${person.name} from Liked?`, 'You can always like them again later.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void api.unlikeUser(person.id).then(() => {
            setSent((prev) => prev.filter((item) => item.id !== person.id));
            setMutual((prev) => prev.filter((item) => item.id !== person.id));
          }).catch((error) => {
            Alert.alert('Could not update', error instanceof Error ? error.message : 'Please try again.');
          });
        },
      },
    ]);
  };

  const items = tab === 'sent' ? sent : tab === 'received' ? received : mutual;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>YOUR CONNECTIONS</Text>
          <Text style={styles.title}>Liked</Text>
        </View>
        <View style={styles.countPill}>
          <Ionicons name="heart" size={13} color={palette.coral} />
          <Text style={styles.countText}>{items.length}</Text>
        </View>
      </View>

      <View style={styles.tabs}>
        {([
          ['sent', `You Liked (${sent.length})`],
          ['received', `Liked You (${received.length})`],
          ['mutual', `Mutual (${mutual.length})`],
        ] as [LikedTab, string][]).map(([key, label]) => (
          <TouchableOpacity key={key} onPress={() => setTab(key)} style={[styles.tab, tab === key && styles.tabActive]}>
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]} numberOfLines={1}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={[styles.list, !items.length && styles.emptyWrap]}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.empty}>
            <Ionicons name="heart-outline" size={32} color={palette.coral} />
            <Text style={styles.emptyTitle}>Loading liked profiles…</Text>
          </View>
        ) : items.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="heart-outline" size={28} color={palette.coral} />
            </View>
            <Text style={styles.emptyTitle}>
              {tab === 'sent' ? 'No liked profiles yet' : tab === 'received' ? 'No likes received yet' : 'No mutual likes yet'}
            </Text>
            <Text style={styles.emptySub}>
              {tab === 'sent'
                ? 'Profiles you like on Dating Cards or after a chat will appear here.'
                : tab === 'received'
                  ? 'When someone likes your profile or Dating Card, they will show up here.'
                  : 'When you and another member both like each other, your mutual match appears here.'}
            </Text>
          </View>
        ) : (
          items.map((person) => {
            const flag = person.originFlag || person.flag || flagForCountry(person.originCountry || person.country, person.originCountryCode || person.countryCode);
            return (
              <TouchableOpacity
                key={`${tab}-${person.id}`}
                activeOpacity={0.85}
                onPress={() => setSelected(person)}
                style={styles.card}
              >
                <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.avatar} />
                <View style={{ flex: 1 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name}>{person.name}, {person.age}</Text>
                    <Text style={styles.flag}>{flag}</Text>
                    {person.likeKind === 'super' && (
                      <View style={styles.superPill}>
                        <Ionicons name="star" size={10} color="#8F6A21" />
                        <Text style={styles.superText}>SUPER</Text>
                      </View>
                    )}
                    {person.mutual && (
                      <View style={styles.mutualPill}>
                        <Text style={styles.mutualText}>MUTUAL</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.meta}>
                    {person.city} · {person.originCountry || person.country} · {new Date(person.likedAt).toLocaleDateString()}
                  </Text>
                </View>
                {tab === 'sent' ? (
                  <TouchableOpacity
                    accessibilityLabel={`Remove ${person.name} from liked`}
                    onPress={() => handleUnlike(person)}
                    style={styles.unlikeBtn}
                  >
                    <Ionicons name="heart-dislike-outline" size={17} color={palette.danger} />
                  </TouchableOpacity>
                ) : (
                  <Ionicons name="chevron-forward" size={18} color={palette.inkMuted} />
                )}
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <UserProfileModal
        partner={selected}
        visible={selected !== null}
        premium={premium}
        isFriend={selected ? approvedFriendIds.includes(selected.id) : false}
        friendPending={selected ? outgoingRequests.includes(selected.id) : false}
        onClose={() => setSelected(null)}
        onAddFriend={onAddFriend}
        onOpenChat={onOpenChat}
        onBlock={(person) => {
          setSent((prev) => prev.filter((item) => item.id !== person.id));
          setReceived((prev) => prev.filter((item) => item.id !== person.id));
          setMutual((prev) => prev.filter((item) => item.id !== person.id));
          return onBlock(person);
        }}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 25, fontWeight: '900', letterSpacing: -0.6 },
  countPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: palette.coralSoft },
  countText: { color: palette.coral, fontSize: 11, fontWeight: '900' },
  tabs: { flexDirection: 'row', gap: 6, marginHorizontal: 18, marginTop: 14, padding: 4, borderRadius: 18, backgroundColor: palette.surfaceAlt },
  tab: { flex: 1, height: 36, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabActive: { backgroundColor: '#FFFFFF' },
  tabText: { color: palette.inkMuted, fontSize: 10, fontWeight: '800' },
  tabTextActive: { color: palette.ink, fontWeight: '900' },
  list: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 28, gap: 10 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 28, paddingBottom: 60 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: palette.ink, fontSize: 17, fontWeight: '900', marginTop: 12 },
  emptySub: { color: palette.inkMuted, fontSize: 10.5, textAlign: 'center', lineHeight: 16, marginTop: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  avatar: { width: 48, height: 48, borderRadius: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  name: { color: palette.ink, fontSize: 13.5, fontWeight: '900' },
  flag: { fontSize: 14 },
  superPill: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: palette.goldSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  superText: { color: '#8F6A21', fontSize: 7.5, fontWeight: '900' },
  mutualPill: { backgroundColor: palette.mintSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  mutualText: { color: '#285F4E', fontSize: 7.5, fontWeight: '900' },
  meta: { color: palette.inkMuted, fontSize: 9.5, marginTop: 3 },
  unlikeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFE9ED', alignItems: 'center', justifyContent: 'center' },
});
