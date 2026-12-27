import { useLiveRefresh } from '../lib/useLiveRefresh';
import { useCreatorMode } from '../components/ThemedPrimitives';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import { palette, shadow } from '../constants/theme';
import { flagForCountry } from '../lib/location';
import { useScreenProtection } from '../lib/screenProtection';
import * as api from '../lib/api';
import type { Partner } from '../types/chat';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  premium: boolean;
  approvedFriendIds: string[];
  outgoingRequests: string[];
  incomingRequestIds: string[];
  onAcceptRequest: (partner: Partner) => void | Promise<void>;
  onBack: () => void;
  onAddFriend: (partner: Partner) => void | Promise<void>;
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onBlock: (partner: Partner) => void | Promise<void>;
  onUpgradePremium: () => void;
  onCoinsSent?: () => void;
}

export default function DatingCardsScreen({
  premium,
  approvedFriendIds,
  outgoingRequests,
  incomingRequestIds,
  onAcceptRequest,
  onBack,
  onAddFriend,
  onOpenChat,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const creatorMode = useCreatorMode();
  // Explicitly protect images in the Dating / Like section from screenshots
  useScreenProtection('dating-cards-likes', true);

  const [cards, setCards] = useState<Partner[]>([]);
  const [dateLabel, setDateLabel] = useState('');
  const [totalToday, setTotalToday] = useState(0);
  const [loading, setLoading] = useState(true);
  const [swiping, setSwiping] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mutualPartner, setMutualPartner] = useState<Partner | null>(null);

  const loadCards = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getDatingCards();
      setCards(res.cards);
      setDateLabel(res.date);
      setTotalToday(res.totalToday);
    } catch (error) {
      if (!silent) Alert.alert('Could not load Dating Cards', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useLiveRefresh(() => loadCards(true));

  useEffect(() => { void loadCards(); }, [loadCards]);

  const current = cards[0] ?? null;

  const handleSwipe = async (action: 'like' | 'pass' | 'super') => {
    if (!current || swiping) return;
    if (action === 'super' && !premium) {
      onUpgradePremium();
      return;
    }
    setSwiping(true);
    const target = current;
    try {
      const res = await api.swipeDatingCard(target.id, action);
      setCards((prev) => prev.slice(1));
      if (res.mutual) {
        setMutualPartner(target);
      }
    } catch (error) {
      Alert.alert('Action failed', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSwiping(false);
    }
  };

  const originFlag = current
    ? current.originFlag || current.flag || flagForCountry(current.originCountry || current.country, current.originCountryCode || current.countryCode)
    : '🌍';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>DAILY SUGGESTIONS · {dateLabel || 'TODAY'}</Text>
          <Text style={styles.title}>Dating Cards</Text>
        </View>
        <View style={styles.shieldPill}>
          <Ionicons name="shield-checkmark" size={13} color={palette.mint} />
          <Text style={styles.shieldText}>{cards.length}/{totalToday}</Text>
        </View>
      </View>

      <View style={styles.privacyBar}>
        <Ionicons name="sparkles-outline" size={14} color={palette.violet} />
        <Text style={styles.privacyText}>Fresh daily picks · Refreshes every 24 hours</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.emptyCard}>
            <Ionicons name="heart-outline" size={34} color={palette.coral} />
            <Text style={styles.emptyTitle}>Preparing today’s cards…</Text>
          </View>
        ) : !current ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Ionicons name="sparkles" size={30} color={palette.coral} />
            </View>
            <Text style={styles.emptyTitle}>You’ve seen all of today’s cards!</Text>
            <Text style={styles.emptySub}>
              New dating suggestions refresh automatically every day. Come back tomorrow or explore Find People Nearby!
            </Text>
            <TouchableOpacity onPress={() => { void loadCards(); }} style={styles.refreshBtn}>
              <Ionicons name="refresh" size={16} color="#FFFFFF" />
              <Text style={styles.refreshBtnText}>Check for new members</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TouchableOpacity activeOpacity={0.92} onPress={() => setProfileOpen(true)} style={styles.card}>
              <PersonAvatar avatar={current.avatar} gender={current.gender} style={styles.cardImage} />
              <LinearGradient colors={['rgba(24,8,16,0.12)', 'transparent', 'rgba(24,8,16,0.95)']} style={StyleSheet.absoluteFill} />

              <View style={styles.cardTopRow}>
                <View style={styles.originPill}>
                  <Text style={styles.originFlag}>{originFlag}</Text>
                  <Text style={styles.originLabel}>{current.originCountry || current.country}</Text>
                </View>
                <View style={styles.rightPills}>
                  {creatorMode && current.isCreator && (
                    <View style={styles.creatorPill}>
                      <Ionicons name="sparkles" size={11} color="#FFF" />
                      <Text style={styles.creatorPillText}>CREATOR</Text>
                    </View>
                  )}
                  <TouchableOpacity onPress={() => setProfileOpen(true)} style={styles.infoBtn}>
                    <Ionicons name="information-circle" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.cardBottom}>
                <View style={styles.nameRow}>
                  <Text style={styles.cardName}>{current.name}, {current.age}</Text>
                  {current.verified && <Ionicons name="checkmark-circle" size={20} color="#73DDBB" />}
                </View>
                <View style={styles.locationRow}>
                  <Ionicons name="location" size={13} color="#F8C6D7" />
                  <Text style={styles.locationText}>
                    {current.locationLabel || `${current.city}, ${current.country}`} · {current.distanceLabel || current.city}
                  </Text>
                </View>
                {current.about ? <Text style={styles.cardAbout} numberOfLines={2}>{current.about}</Text> : null}
                <View style={styles.interests}>
                  {current.interests.slice(0, 4).map((tag) => (
                    <View key={tag} style={styles.interestChip}>
                      <Text style={styles.interestText}>{tag}</Text>
                    </View>
                  ))}
                </View>
                <Text style={styles.tapHint}>Tap card for full profile, Mail, Coins, or Report</Text>
              </View>
            </TouchableOpacity>

            <View style={styles.controls}>
              <TouchableOpacity disabled={swiping} onPress={() => { void handleSwipe('pass'); }} style={[styles.controlBtn, styles.passBtn]}>
                <Ionicons name="close" size={28} color={palette.inkSoft} />
                <Text style={styles.controlLabel}>Pass</Text>
              </TouchableOpacity>

              <TouchableOpacity disabled={swiping} onPress={() => { void handleSwipe('super'); }} style={[styles.controlBtn, styles.superBtn]}>
                <Ionicons name="star" size={24} color={palette.gold} />
                <Text style={[styles.controlLabel, { color: '#8F6A21' }]}>Super</Text>
              </TouchableOpacity>

              <TouchableOpacity disabled={swiping} onPress={() => { void handleSwipe('like'); }} style={[styles.controlBtn, styles.likeBtn]}>
                <Ionicons name="heart" size={28} color="#FFFFFF" />
                <Text style={[styles.controlLabel, { color: '#FFFFFF' }]}>Like</Text>
              </TouchableOpacity>

              <TouchableOpacity onPress={() => setProfileOpen(true)} style={[styles.controlBtn, styles.mailBtn]}>
                <Ionicons name="mail" size={22} color={palette.violet} />
                <Text style={[styles.controlLabel, { color: palette.violet }]}>Mail</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>

      <Modal visible={mutualPartner !== null} transparent animationType="fade" onRequestClose={() => setMutualPartner(null)}>
        {mutualPartner && (
          <View style={styles.mutualShade}>
            <LinearGradient colors={['#2E0B19', '#731534', '#A52A4D']} style={styles.mutualCard}>
              <Ionicons name="heart" size={40} color="#FFD5E1" />
              <Text style={styles.mutualTitle}>It’s a Mutual Match!</Text>
              <Text style={styles.mutualSub}>You and {mutualPartner.name} both liked each other on Daily Dating Cards.</Text>
              <PersonAvatar avatar={mutualPartner.avatar} gender={mutualPartner.gender} style={styles.mutualAvatar} />
              <TouchableOpacity
                onPress={() => {
                  const target = mutualPartner;
                  setMutualPartner(null);
                  if (approvedFriendIds.includes(target.id)) onOpenChat(target);
                  else if (incomingRequestIds.includes(target.id)) void onAcceptRequest(target);
                  else void onAddFriend(target);
                }}
                disabled={outgoingRequests.includes(mutualPartner.id) && !incomingRequestIds.includes(mutualPartner.id) && !approvedFriendIds.includes(mutualPartner.id)}
                style={styles.mutualBtn}
              >
                <Ionicons name="person-add" size={18} color={palette.coral} />
                <Text style={styles.mutualBtnText}>{approvedFriendIds.includes(mutualPartner.id) ? 'Chat' : incomingRequestIds.includes(mutualPartner.id) ? 'Accept Request' : outgoingRequests.includes(mutualPartner.id) ? 'Request Sent' : 'Send Friend Request'}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setMutualPartner(null)} style={styles.mutualLater}>
                <Text style={styles.mutualLaterText}>Keep swiping</Text>
              </TouchableOpacity>
            </LinearGradient>
          </View>
        )}
      </Modal>

      <UserProfileModal
        partner={current}
        visible={profileOpen && current !== null}
        premium={premium}
        isFriend={current ? approvedFriendIds.includes(current.id) : false}
        friendPending={current ? outgoingRequests.includes(current.id) : false}
        onClose={() => setProfileOpen(false)}
        onAddFriend={onAddFriend}
        onOpenChat={onOpenChat}
        onBlock={async (person) => {
          await onBlock(person);
          setCards((prev) => prev.filter((item) => item.id !== person.id));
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
  eyebrow: { color: palette.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: palette.ink, fontSize: 25, fontWeight: '900', letterSpacing: -0.6 },
  shieldPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.mintSoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  shieldText: { color: '#285F4E', fontSize: 10, fontWeight: '900' },
  privacyBar: { marginHorizontal: 18, marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: palette.violetSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14 },
  privacyText: { color: palette.violet, fontSize: 9.5, fontWeight: '800', flex: 1 },
  body: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 28 },
  card: { height: 455, borderRadius: 28, overflow: 'hidden', backgroundColor: palette.surfaceAlt, ...shadow.card },
  cardImage: { width: '100%', height: '100%' },
  cardTopRow: { position: 'absolute', top: 14, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  originPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(20,10,20,0.68)', paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14 },
  originFlag: { fontSize: 16 },
  originLabel: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  rightPills: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  creatorPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.coral, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 },
  creatorPillText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900' },
  infoBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(20,10,20,0.6)', alignItems: 'center', justifyContent: 'center' },
  cardBottom: { position: 'absolute', left: 16, right: 16, bottom: 16 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardName: { color: '#FFFFFF', fontSize: 25, fontWeight: '900' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  locationText: { color: 'rgba(255,255,255,0.82)', fontSize: 10.5, fontWeight: '700', flex: 1 },
  cardAbout: { color: 'rgba(255,255,255,0.88)', fontSize: 11.5, lineHeight: 16, marginTop: 8 },
  interests: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  interestChip: { backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  interestText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  tapHint: { color: 'rgba(255,255,255,0.6)', fontSize: 9, fontWeight: '700', marginTop: 10 },
  controls: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 16 },
  controlBtn: { flex: 1, height: 70, borderRadius: 22, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, ...shadow.card },
  passBtn: { backgroundColor: '#FFFFFF' },
  superBtn: { backgroundColor: palette.goldSoft, borderColor: '#EBD3A5' },
  likeBtn: { backgroundColor: palette.coral, borderColor: palette.coral },
  mailBtn: { backgroundColor: palette.violetSoft, borderColor: '#DFC5D2' },
  controlLabel: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '900' },
  emptyCard: { backgroundColor: '#FFFFFF', borderRadius: 26, padding: 28, alignItems: 'center', borderWidth: 1, borderColor: palette.line, marginTop: 30 },
  emptyIcon: { width: 68, height: 68, borderRadius: 24, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: palette.ink, fontSize: 18, fontWeight: '900', textAlign: 'center', marginTop: 14 },
  emptySub: { color: palette.inkMuted, fontSize: 11, lineHeight: 17, textAlign: 'center', marginTop: 7 },
  refreshBtn: { marginTop: 18, height: 46, paddingHorizontal: 20, borderRadius: 23, backgroundColor: palette.coral, flexDirection: 'row', alignItems: 'center', gap: 7 },
  refreshBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  mutualShade: { flex: 1, backgroundColor: 'rgba(20,6,14,0.78)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  mutualCard: { width: '100%', borderRadius: 28, padding: 24, alignItems: 'center' },
  mutualTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', marginTop: 10 },
  mutualSub: { color: 'rgba(255,255,255,0.8)', fontSize: 12, textAlign: 'center', lineHeight: 18, marginTop: 6 },
  mutualAvatar: { width: 96, height: 96, borderRadius: 34, borderWidth: 3, borderColor: '#FFFFFF', marginVertical: 18 },
  mutualBtn: { width: '100%', height: 50, borderRadius: 25, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  mutualBtnText: { color: palette.coral, fontSize: 13, fontWeight: '900' },
  mutualLater: { padding: 12, marginTop: 4 },
  mutualLaterText: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '800' },
});
