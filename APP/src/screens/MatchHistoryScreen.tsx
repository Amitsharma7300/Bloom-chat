import { useLiveRefresh } from '../lib/useLiveRefresh';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import { palette, shadow } from '../constants/theme';
import { flagForCountry } from '../lib/location';
import * as api from '../lib/api';
import type { MatchHistoryItem, Partner } from '../types/chat';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  premium: boolean;
  approvedFriendIds: string[];
  outgoingRequests: string[];
  onBack: () => void;
  onUpgradePremium: () => void;
  onAddFriend: (partner: Partner) => void | Promise<void>;
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onBlock: (partner: Partner) => void | Promise<void>;
  onCoinsSent?: () => void;
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return 'Active';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return `${mins}m ${rem}s`;
}

export default function MatchHistoryScreen({
  premium,
  approvedFriendIds,
  outgoingRequests,
  onBack,
  onUpgradePremium,
  onAddFriend,
  onOpenChat,
  onBlock,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(!premium);
  const [totalMatches, setTotalMatches] = useState(0);
  const [history, setHistory] = useState<MatchHistoryItem[]>([]);
  const [selected, setSelected] = useState<Partner | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getMatchHistory();
      setLocked(false);
      setTotalMatches(res.totalMatches);
      setHistory(res.history);
    } catch (error) {
      if (error instanceof api.ApiError && (error.status === 402 || error.code === 'PREMIUM_REQUIRED')) {
        setLocked(true);
        setTotalMatches(Number(error.payload?.totalMatches ?? 0));
      } else {
        if (!silent) Alert.alert('Could not load Match History', error instanceof Error ? error.message : 'Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, []);
  useLiveRefresh(() => load(true));

  useEffect(() => { void load(); }, [load, premium]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>PREMIUM ARCHIVE</Text>
          <Text style={styles.title}>Match History</Text>
        </View>
        <View style={styles.proBadge}>
          <Ionicons name="diamond" size={13} color={palette.gold} />
          <Text style={styles.proBadgeText}>PRO</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.emptyBox}>
            <Ionicons name="time-outline" size={30} color={palette.coral} />
            <Text style={styles.emptyTitle}>Loading match history…</Text>
          </View>
        ) : locked ? (
          <View style={styles.paywallWrap}>
            <LinearGradient colors={['#2E0B1A', '#6D1936', '#9D294D']} style={styles.paywallHero}>
              <View style={styles.lockCircle}>
                <Ionicons name="diamond" size={30} color="#F9D58B" />
              </View>
              <Text style={styles.paywallTitle}>Match History is a Premium Feature</Text>
              <Text style={styles.paywallSub}>
                {totalMatches > 0
                  ? `You have ${totalMatches} previous match${totalMatches === 1 ? '' : 'es'} saved. Upgrade to Bloom Premium to view everyone you’ve matched with, send mail, or reconnect.`
                  : 'Revisit every person you’ve matched with, view chat durations, and reconnect anytime with Bloom Premium.'}
              </Text>
              <View style={styles.perkList}>
                {[
                  ['time-outline', 'Full history of all previous matches'],
                  ['location-outline', 'Exact profile locations (with consent)'],
                  ['options-outline', 'Unlimited Male & Female match filters'],
                  ['star-outline', 'Super Likes on Daily Dating Cards'],
                ].map(([icon, text]) => (
                  <View key={text} style={styles.perkRow}>
                    <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={16} color="#F9D58B" />
                    <Text style={styles.perkText}>{text}</Text>
                  </View>
                ))}
              </View>
              <TouchableOpacity onPress={onUpgradePremium} style={styles.unlockBtn} activeOpacity={0.86}>
                <Ionicons name="diamond" size={18} color={palette.coral} />
                <Text style={styles.unlockBtnText}>Unlock Match History with Pro</Text>
              </TouchableOpacity>
            </LinearGradient>
          </View>
        ) : history.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="time-outline" size={28} color={palette.coral} />
            </View>
            <Text style={styles.emptyTitle}>No matches recorded yet</Text>
            <Text style={styles.emptySub}>Every random match you start on Bloom will be archived here for easy reconnecting.</Text>
          </View>
        ) : (
          <View style={styles.list}>
            <View style={styles.summaryPill}>
              <Ionicons name="sparkles" size={15} color={palette.gold} />
              <Text style={styles.summaryText}>Showing {history.length} previous match{history.length === 1 ? '' : 'es'}</Text>
            </View>
            {history.map((item) => {
              const flag = item.partner.originFlag || item.partner.flag || flagForCountry(item.partner.originCountry || item.partner.country, item.partner.originCountryCode || item.partner.countryCode);
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setSelected(item.partner)}
                  activeOpacity={0.85}
                  style={styles.card}
                >
                  <PersonAvatar avatar={item.partner.avatar} gender={item.partner.gender} style={styles.avatar} />
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name}>{item.partner.name}, {item.partner.age}</Text>
                      <Text style={styles.flag}>{flag}</Text>
                      {item.partner.verified && <Ionicons name="checkmark-circle" size={14} color={palette.mint} />}
                    </View>
                    <Text style={styles.meta}>
                      {item.preference} · {item.mode} · {formatDuration(item.durationSeconds)}
                    </Text>
                    <Text style={styles.date}>
                      {new Date(item.matchedAt).toLocaleDateString()} at {new Date(item.matchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  <View style={styles.rightCol}>
                    {item.isFriend ? (
                      <TouchableOpacity onPress={() => onOpenChat(item.partner)} style={styles.chatChip}>
                        <Ionicons name="chatbubble-ellipses" size={14} color="#FFFFFF" />
                      </TouchableOpacity>
                    ) : (
                      <Ionicons name="chevron-forward" size={18} color={palette.inkMuted} />
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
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
        onBlock={async (person) => {
          await onBlock(person);
          void load();
        }}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, marginBottom: 12 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: palette.gold, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 25, fontWeight: '900', letterSpacing: -0.6 },
  proBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.goldSoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 13 },
  proBadgeText: { color: '#8F6A21', fontSize: 9.5, fontWeight: '900' },
  content: { paddingHorizontal: 18, paddingBottom: 30 },
  paywallWrap: { marginTop: 8 },
  paywallHero: { borderRadius: 28, padding: 22, alignItems: 'center', ...shadow.card },
  lockCircle: { width: 66, height: 66, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  paywallTitle: { color: '#FFFFFF', fontSize: 21, fontWeight: '900', textAlign: 'center', marginTop: 15 },
  paywallSub: { color: 'rgba(255,255,255,0.8)', fontSize: 11.5, lineHeight: 17, textAlign: 'center', marginTop: 7 },
  perkList: { alignSelf: 'stretch', marginTop: 18, gap: 10, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 18, padding: 14 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  perkText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', flex: 1 },
  unlockBtn: { marginTop: 18, alignSelf: 'stretch', height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  unlockBtnText: { color: palette.coral, fontSize: 13, fontWeight: '900' },
  summaryPill: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: palette.goldSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, marginBottom: 4 },
  summaryText: { color: '#8F6A21', fontSize: 10.5, fontWeight: '900' },
  list: { gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  avatar: { width: 52, height: 52, borderRadius: 18 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { color: palette.ink, fontSize: 14, fontWeight: '900' },
  flag: { fontSize: 15 },
  meta: { color: palette.coral, fontSize: 10, fontWeight: '800', marginTop: 3 },
  date: { color: palette.inkMuted, fontSize: 9, marginTop: 2 },
  rightCol: { alignItems: 'center', justifyContent: 'center' },
  chatChip: { width: 34, height: 34, borderRadius: 17, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  emptyBox: { alignItems: 'center', paddingVertical: 46, paddingHorizontal: 26, backgroundColor: '#FFFFFF', borderRadius: 24, borderWidth: 1, borderColor: palette.line, marginTop: 16 },
  emptyIcon: { width: 60, height: 60, borderRadius: 20, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: palette.ink, fontSize: 16, fontWeight: '900', marginTop: 12 },
  emptySub: { color: palette.inkMuted, fontSize: 11, textAlign: 'center', lineHeight: 16, marginTop: 5 },
});
