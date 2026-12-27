import { useCreatorMode } from '../components/ThemedPrimitives';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Partner } from '../types/chat';
import { palette, shadow } from '../constants/theme';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import { flagForCountry } from '../lib/location';
import type { CallMode } from '../components/CallOverlay.types';
import * as api from '../lib/api';

interface Props {
  people?: Partner[];
  premium?: boolean;
  outgoingRequests?: string[];
  incomingRequestIds?: string[];
  onAcceptRequest?: (partner: Partner) => void | Promise<void>;
  approvedFriendIds?: string[];
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onAddFriend?: (partner: Partner) => void | Promise<void>;
  onBlock?: (partner: Partner) => void | Promise<void>;
  onUpgradePremium?: () => void;
  onOpenNearby?: () => void;
  onOpenDating?: () => void;
  onOpenHistory?: () => void;
  onCoinsSent?: () => void;
  onBack?: () => void;
  title?: string;
}
type Filter = 'All' | 'Women' | 'Men';

export default function PeopleScreen({
  people: sourcePeople = [],
  premium = false,
  outgoingRequests = [],
  incomingRequestIds = [],
  onAcceptRequest,
  approvedFriendIds = [],
  onOpenChat,
  onAddFriend,
  onBlock,
  onUpgradePremium,
  onOpenNearby,
  onOpenDating,
  onOpenHistory,
  onCoinsSent,
  onBack,
  title = 'For You',
}: Props) {
  const insets = useSafeAreaInsets();
  const creatorMode = useCreatorMode();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [selected, setSelected] = useState<Partner | null>(null);
  const [requested, setRequested] = useState<string[]>([]);

  useEffect(() => api.onFriendRequestCancelled((receiverId) => {
    setRequested((current) => current.filter((id) => id !== receiverId));
  }), []);

  const people = useMemo(
    () =>
      sourcePeople.filter((person) => {
        const genderMatch = filter === 'All' || (filter === 'Women' ? person.gender === 'Woman' : person.gender === 'Man');
        const textMatch = `${person.name} ${person.country} ${person.city} ${person.interests.join(' ')}`
          .toLowerCase()
          .includes(query.toLowerCase());
        return genderMatch && textMatch;
      }),
    [filter, query, sourcePeople]
  );

  const toggleRequest = async (id: string) => {
    if (approvedFriendIds.includes(id)) return;
    const person = sourcePeople.find((item) => item.id === id);
    if (!person) return;
    if (incomingRequestIds.includes(id)) {
      await onAcceptRequest?.(person);
    } else {
      if (requested.includes(id) || outgoingRequests.includes(id)) return;
      await onAddFriend?.(person);
      setRequested((current) => current.includes(id) ? current : [...current, id]);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        {onBack && (
          <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.back}>
            <Ionicons name="arrow-back" size={20} color={palette.ink} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>PEOPLE PICKED FOR YOU</Text>
          <Text style={styles.title}>{title}</Text>
        </View>
        <View style={styles.privatePill}>
          <Ionicons name="lock-closed" size={13} color={palette.mint} />
          <Text style={styles.privateText}>Private IDs</Text>
        </View>
      </View>

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={palette.inkMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search interests, city, or country"
          placeholderTextColor={palette.inkMuted}
          style={styles.searchInput}
        />
      </View>

      {/* Quick Discovery Pills: Nearby, Dating Cards, Match History */}
      {(onOpenNearby || onOpenDating || onOpenHistory) && (
        <ScrollView horizontal style={styles.shortcuts} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shortcutStrip}>
          {onOpenNearby && (
            <TouchableOpacity onPress={onOpenNearby} style={styles.shortcutChip}>
              <Ionicons name="location" size={14} color={palette.mint} />
              <Text style={styles.shortcutText}>Find People Nearby</Text>
            </TouchableOpacity>
          )}
          {onOpenDating && (
            <TouchableOpacity onPress={onOpenDating} style={styles.shortcutChip}>
              <Ionicons name="heart" size={14} color={palette.coral} />
              <Text style={styles.shortcutText}>Dating Cards</Text>
            </TouchableOpacity>
          )}
          {onOpenHistory && (
            <TouchableOpacity onPress={onOpenHistory} style={[styles.shortcutChip, { backgroundColor: palette.goldSoft, borderColor: '#EBD3A5' }]}>
              <Ionicons name="time" size={14} color={palette.gold} />
              <Text style={[styles.shortcutText, { color: '#8F6A21' }]}>Match History · PRO</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      <View style={styles.filters}>
        {(['All', 'Women', 'Men'] as Filter[]).map((item) => (
          <TouchableOpacity key={item} onPress={() => setFilter(item)} style={[styles.filter, filter === item && styles.filterActive]}>
            <Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.discoverRow}>
        <View>
          <Text style={styles.discoverTitle}>New connections</Text>
          <Text style={styles.discoverSubtitle}>Tap any profile for Location, Origin, Mail, Report & Coins.</Text>
        </View>
        <View style={styles.countPill}>
          <Text style={styles.countText}>{people.length}</Text>
        </View>
      </View>

      <ScrollView style={styles.peopleScroll} contentContainerStyle={[styles.grid, !people.length && styles.emptyGrid]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
        {people.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="search" size={25} color={palette.coral} />
            </View>
            <Text style={styles.emptyTitle}>{query ? 'No people found' : 'No members here yet'}</Text>
            <Text style={styles.emptyText}>
              {query ? 'Try a different name, country, interest, or gender filter.' : 'Real member profiles will appear here when more people join Bloom.'}
            </Text>
          </View>
        ) : (
          people.map((person) => {
            const sent = requested.includes(person.id) || outgoingRequests.includes(person.id) || approvedFriendIds.includes(person.id);
            const incoming = !approvedFriendIds.includes(person.id) && incomingRequestIds.includes(person.id);
            const flag = person.originFlag || person.flag || flagForCountry(person.originCountry || person.country, person.originCountryCode || person.countryCode);
            return (
              <TouchableOpacity key={person.id} onPress={() => setSelected(person)} style={styles.card} activeOpacity={0.82}>
                <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.image} />
                <LinearGradient colors={['transparent', 'rgba(18,12,25,0.92)']} style={styles.overlay} />
                <View style={styles.online}>
                  <View style={[styles.onlineDot, (person.isDemo || !person.online) && styles.offlineDot]} />
                  <Text style={styles.onlineText}>{creatorMode && person.isCreator ? 'Creator' : person.isDemo ? 'Preview' : person.online ? 'Online' : 'Member'}</Text>
                </View>
                <View style={styles.cardInfo}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>{person.name}, {person.age}</Text>
                    {person.verified && <Ionicons name="checkmark-circle" size={14} color="#73DDBB" />}
                  </View>
                  <Text style={styles.meta} numberOfLines={1}>
                    {flag} {person.originCountry || person.country} · {person.distanceLabel || person.city}
                  </Text>
                  <View style={styles.interests}>
                    {person.interests.slice(0, 2).map((interest) => (
                      <View key={interest} style={styles.interest}>
                        <Text style={styles.interestText}>{interest}</Text>
                      </View>
                    ))}
                  </View>
                </View>
                <TouchableOpacity
                  onPress={(event) => {
                    event.stopPropagation();
                    void toggleRequest(person.id).catch(() => {});
                  }}
                  accessibilityLabel={incoming ? `Accept request from ${person.name}` : sent ? `Request sent or already friends with ${person.name}` : `Add ${person.name} as a friend`}
                  disabled={sent && !incoming}
                  style={[styles.requestButton, sent && styles.requestSent]}
                >
                  <Ionicons name={incoming ? 'checkmark-circle' : sent ? 'checkmark' : 'person-add'} size={17} color={sent ? palette.mint : '#FFFFFF'} />
                </TouchableOpacity>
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
        friendPending={selected ? (requested.includes(selected.id) || outgoingRequests.includes(selected.id)) : false}
        onClose={() => setSelected(null)}
        onAddFriend={person => toggleRequest(person.id)}
        onOpenChat={onOpenChat}
        onBlock={onBlock}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { paddingHorizontal: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 27, fontWeight: '900', letterSpacing: -0.8 },
  privatePill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 15, backgroundColor: palette.mintSoft },
  privateText: { color: '#3D7865', fontSize: 8.5, fontWeight: '900' },
  search: { marginHorizontal: 18, height: 44, borderRadius: 22, paddingHorizontal: 13, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  searchInput: { flex: 1, color: palette.ink, fontSize: 11.5 },
  shortcutStrip: { paddingHorizontal: 18, paddingTop: 11, gap: 8 },
  shortcuts: { flexGrow: 0, flexShrink: 0 },
  peopleScroll: { flex: 1, width: '100%' },
  shortcutChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  shortcutText: { color: palette.ink, fontSize: 10, fontWeight: '900' },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 18, marginTop: 10 },
  filter: { paddingHorizontal: 15, paddingVertical: 7, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  filterActive: { backgroundColor: palette.ink, borderColor: palette.ink },
  filterText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '800' },
  filterTextActive: { color: '#FFFFFF' },
  grid: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 25, flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { width: '48.5%', height: 244, borderRadius: 22, overflow: 'hidden', backgroundColor: palette.surfaceAlt, ...shadow.card },
  image: { width: '100%', height: '100%' },
  overlay: { position: 'absolute', left: 0, right: 0, top: '32%', bottom: 0 },
  online: { position: 'absolute', top: 9, left: 9, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(20,13,28,0.62)', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 11 },
  onlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#4BE0AD' },
  offlineDot: { backgroundColor: '#B8ACB5' },
  onlineText: { color: '#FFFFFF', fontSize: 7.5, fontWeight: '800' },
  cardInfo: { position: 'absolute', left: 11, right: 11, bottom: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  meta: { color: 'rgba(255,255,255,0.74)', fontSize: 8.5, marginTop: 3 },
  interests: { flexDirection: 'row', gap: 4, marginTop: 7 },
  interest: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 9 },
  interestText: { color: '#FFFFFF', fontSize: 7.5, fontWeight: '800' },
  requestButton: { position: 'absolute', top: 9, right: 9, width: 34, height: 34, borderRadius: 14, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  requestSent: { backgroundColor: '#FFFFFF' },
  emptyGrid: { flexGrow: 1, width: '100%', flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'center', paddingTop: 24, paddingBottom: 24 },
  empty: { width: '100%', maxWidth: 300, alignSelf: 'center', alignItems: 'center', paddingHorizontal: 12 },
  emptyIcon: { width: 58, height: 58, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  emptyTitle: { color: palette.ink, fontSize: 17, fontWeight: '900', marginTop: 12, textAlign: 'center' },
  emptyText: { color: palette.inkMuted, fontSize: 10.5, lineHeight: 16, textAlign: 'center', marginTop: 5 },
  back: { width: 39, height: 39, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  discoverRow: { marginHorizontal: 18, marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  discoverTitle: { color: palette.ink, fontSize: 15.5, fontWeight: '900', letterSpacing: -0.2 },
  discoverSubtitle: { color: palette.inkMuted, fontSize: 9, marginTop: 2 },
  countPill: { minWidth: 30, height: 30, paddingHorizontal: 8, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  countText: { color: palette.coral, fontSize: 11, fontWeight: '900' },
});
