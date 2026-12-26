import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConversationSummary, Partner } from '../types/chat';
import { palette } from '../constants/theme';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  onOpenChat: (partner: Partner, initialCallMode?: CallMode) => void;
  onBack?: () => void;
  onOpenBlocked?: () => void;
  onAddFriend?: (partner: Partner) => void | Promise<void>;
  onBlock?: (partner: Partner) => void | Promise<void>;
  onUpgradePremium?: () => void;
  onCoinsSent?: () => void;
  premium?: boolean;
  initialView?: 'Chats' | 'Requests';
  people?: Partner[];
  requests?: Partner[];
  sentRequests?: Partner[];
  conversations?: ConversationSummary[];
  onAcceptRequest?: (person: Partner) => void;
  onDeclineRequest?: (person: Partner) => void;
  onUnfriend?: (person: Partner) => void | Promise<void>;
}

function relativeTime(value?: string) {
  if (!value) return '';
  const elapsed = Date.now() - new Date(value).getTime();
  const minutes = Math.max(1, Math.floor(elapsed / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export default function FriendsScreen({
  onOpenChat,
  onBack,
  onOpenBlocked,
  onAddFriend,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
  premium = false,
  initialView = 'Chats',
  people = [],
  requests = [],
  sentRequests = [],
  conversations = [],
  onAcceptRequest,
  onDeclineRequest,
  onUnfriend,
}: Props) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<'Chats' | 'Friends' | 'Requests'>(initialView);
  const [query, setQuery] = useState('');
  const [requestTab, setRequestTab] = useState<'Received' | 'Sent'>('Received');
  const [selectedProfile, setSelectedProfile] = useState<Partner | null>(null);
  const search = query.trim().toLowerCase();
  const conversationByFriend = new Map(conversations.map((item) => [item.partner.id, item]));
  const chatItems = people
    .filter((person) => person.name.toLowerCase().includes(search))
    .map((person) => {
      const conversation = conversationByFriend.get(person.id);
      return { id: conversation?.id ?? person.id, partner: person, lastMessage: conversation?.lastMessage ?? null, updatedAt: conversation?.updatedAt ?? '' };
    })
    .sort((a, b) => (b.updatedAt ? new Date(b.updatedAt).getTime() : 0) - (a.updatedAt ? new Date(a.updatedAt).getTime() : 0));
  const shown = people.filter((person) => person.name.toLowerCase().includes(search));
  const shownRequests = (requestTab === 'Sent' ? sentRequests : requests).filter((person) => person.name.toLowerCase().includes(search));
  const emptyTitle = search ? 'No results' : view === 'Chats' ? 'No chats yet' : requestTab === 'Sent' ? 'No sent requests' : 'No received requests';
  const emptyText = search ? 'Try a different name.' : view === 'Chats' ? 'Accept a friend request to keep a conversation here.' : requestTab === 'Sent' ? 'Requests you send will appear here until they are accepted.' : 'New requests will appear here when someone adds you.';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 14 }]}>
      <View style={styles.header}>
        {onBack && (
          <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.back}>
            <Ionicons name="arrow-back" size={20} color={palette.ink} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>YOUR PEOPLE</Text>
          <Text style={styles.title}>Friends & chats</Text>
        </View>
        {onOpenBlocked ? (
          <TouchableOpacity accessibilityLabel="Blocked users" onPress={onOpenBlocked} style={styles.blockedBtn}>
            <Ionicons name="ban-outline" size={16} color={palette.danger} />
            <Text style={styles.blockedBtnText}>Blocked</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.add}>
            <Ionicons name="shield-checkmark" size={20} color={palette.mint} />
          </View>
        )}
      </View>

      <View style={styles.tabs}>
        {(['Chats', 'Requests'] as const).map((item) => (
          <TouchableOpacity key={item} onPress={() => setView(item)} style={[styles.tab, view === item && styles.tabActive]}>
            <Text style={[styles.tabText, view === item && styles.tabTextActive]}>{item}</Text>
            {item === 'Requests' && requests.length > 0 && (
              <View style={styles.requestBadge}>
                <Text style={styles.requestBadgeText}>{requests.length}</Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </View>

      {view === 'Requests' && <View accessibilityRole="tablist" style={styles.requestTabs}>
        {(['Received', 'Sent'] as const).map(tab => (
          <TouchableOpacity key={tab} accessibilityRole="tab" accessibilityLabel={`${tab} requests`} accessibilityState={{ selected: requestTab === tab }} onPress={() => setRequestTab(tab)} style={[styles.requestTab, requestTab === tab && styles.tabActive]}>
            <Ionicons name={tab === 'Sent' ? 'paper-plane-outline' : 'download-outline'} size={15} color={requestTab === tab ? palette.coral : palette.inkMuted} />
            <Text style={[styles.tabText, requestTab === tab && styles.tabTextActive]}>{tab}</Text>
            <Text style={styles.requestCount}>{tab === 'Sent' ? sentRequests.length : requests.length}</Text>
          </TouchableOpacity>
        ))}
      </View>}

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={palette.inkMuted} />
        <TextInput value={query} onChangeText={setQuery} placeholder="Search your people" placeholderTextColor={palette.inkMuted} style={styles.searchInput} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.list,
          ((view === 'Chats' && !chatItems.length) || (view === 'Requests' && !shownRequests.length)) && styles.emptyList,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {view === 'Chats' && chatItems.map((item) => (
          <TouchableOpacity key={item.id} onPress={() => onOpenChat(item.partner)} style={styles.chatRow}>
            <TouchableOpacity onPress={() => setSelectedProfile(item.partner)}>
              <PersonAvatar avatar={item.partner.avatar} gender={item.partner.gender} style={styles.chatAvatar} />
              {item.partner.online && <View style={styles.online} />}
            </TouchableOpacity>
            <View style={styles.chatBody}>
              <View style={styles.chatTop}>
                <View style={styles.personNameRow}>
                  <Text style={styles.personName}>{item.partner.name}</Text>
                  <Text style={{ fontSize: 13 }}>{item.partner.originFlag || item.partner.flag}</Text>
                  {item.partner.verified && <Ionicons name="checkmark-circle" size={13} color={palette.violet} />}
                </View>
                <Text style={styles.time}>{relativeTime(item.updatedAt)}</Text>
              </View>
              <View style={styles.chatBottom}>
                <Text numberOfLines={1} style={styles.preview}>{item.lastMessage || 'Start the conversation'}</Text>
              </View>
            </View>
          </TouchableOpacity>
        ))}

        {view === 'Friends' && shown.map((person) => (
          <TouchableOpacity key={person.id} onPress={() => onOpenChat(person)} style={styles.chatRow}>
            <TouchableOpacity onPress={() => setSelectedProfile(person)}>
              <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.chatAvatar} />
              {person.online && <View style={styles.online} />}
            </TouchableOpacity>
            <View style={styles.chatBody}>
              <View style={styles.chatTop}>
                <View style={styles.personNameRow}>
                  <Text style={styles.personName}>{person.name}</Text>
                  <Text style={{ fontSize: 13 }}>{person.originFlag || person.flag}</Text>
                  {person.verified && <Ionicons name="checkmark-circle" size={13} color={palette.violet} />}
                </View>
                <TouchableOpacity onPress={() => setSelectedProfile(person)} style={styles.profilePill}>
                  <Text style={styles.profilePillText}>Profile</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.preview}>Tap to chat · Tap Profile for Location, Mail or Coins</Text>
            </View>
          </TouchableOpacity>
        ))}

        {view === 'Requests' && shownRequests.map((person) => (
          <View key={person.id} style={styles.requestCard}>
            <TouchableOpacity onPress={() => setSelectedProfile(person)}>
              <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.requestAvatar} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSelectedProfile(person)} style={{ flex: 1 }}>
              <Text style={styles.personName}>{person.name} {person.originFlag || person.flag}</Text>
              <Text style={styles.requestMeta}>{requestTab === 'Sent' ? 'Request sent · Pending' : 'Wants to be friends · Tap to view profile'}</Text>
            </TouchableOpacity>
            {requestTab === 'Received' ? <>
              <TouchableOpacity accessibilityLabel={`Decline ${person.name}`} onPress={() => onDeclineRequest?.(person)} style={styles.decline}>
                <Ionicons name="close" size={18} color={palette.inkMuted} />
              </TouchableOpacity>
              <TouchableOpacity accessibilityLabel={`Accept ${person.name}`} onPress={() => onAcceptRequest?.(person)} style={styles.accept}>
                <Ionicons name="checkmark" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </> : <Ionicons name="time-outline" size={20} color={palette.inkMuted} />}
          </View>
        ))}

        {((view === 'Chats' && !chatItems.length) || (view === 'Friends' && !shown.length) || (view === 'Requests' && !shownRequests.length)) && (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name={view === 'Chats' ? 'chatbubbles-outline' : view === 'Friends' ? 'people-outline' : 'person-add-outline'} size={27} color={palette.coral} />
            </View>
            <Text style={styles.emptyTitle}>{emptyTitle}</Text>
            <Text style={styles.emptyText}>{emptyText}</Text>
          </View>
        )}
      </ScrollView>

      <UserProfileModal
        partner={selectedProfile}
        visible={selectedProfile !== null}
        premium={premium}
        isFriend={selectedProfile ? people.some((f) => f.id === selectedProfile.id) : false}
        friendPending={selectedProfile ? sentRequests.some(person => person.id === selectedProfile.id) : false}
        onClose={() => setSelectedProfile(null)}
        onAddFriend={onAddFriend}
        onOpenChat={onOpenChat}
        onBlock={onBlock}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
        onUnfriend={onUnfriend}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  eyebrow: { color: palette.coral, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 27, fontWeight: '900', letterSpacing: -0.8 },
  add: { width: 41, height: 41, borderRadius: 20, backgroundColor: palette.coralSoft, alignItems: 'center', justifyContent: 'center' },
  blockedBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, height: 36, borderRadius: 18, backgroundColor: '#FFE9ED', borderWidth: 1, borderColor: '#F6C8D3' },
  blockedBtnText: { color: palette.danger, fontSize: 10, fontWeight: '900' },
  tabs: { marginHorizontal: 18, marginTop: 18, padding: 4, borderRadius: 20, backgroundColor: palette.surfaceAlt, flexDirection: 'row' },
  tab: { flex: 1, height: 35, borderRadius: 17, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5 },
  tabActive: { backgroundColor: '#FFFFFF' },
  tabText: { color: palette.inkMuted, fontSize: 10.5, fontWeight: '800' },
  tabTextActive: { color: palette.ink },
  requestTabs: { marginHorizontal: 18, marginTop: 10, padding: 3, borderRadius: 16, backgroundColor: palette.surfaceAlt, flexDirection: 'row', gap: 4 },
  requestTab: { flex: 1, minHeight: 34, borderRadius: 13, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  requestCount: { color: palette.inkMuted, fontSize: 10, fontWeight: '800' },
  requestBadge: { minWidth: 17, height: 17, borderRadius: 9, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  requestBadgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  search: { marginHorizontal: 18, height: 43, borderRadius: 21, paddingHorizontal: 13, marginTop: 13, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  searchInput: { flex: 1, color: palette.ink, fontSize: 12 },
  list: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 22 },
  chatRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: palette.line },
  chatAvatar: { width: 52, height: 52, borderRadius: 18 },
  online: { position: 'absolute', right: -1, bottom: -1, width: 13, height: 13, borderRadius: 7, backgroundColor: palette.mint, borderWidth: 2, borderColor: palette.canvas },
  chatBody: { flex: 1, marginLeft: 11 },
  chatTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  personNameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  personName: { color: palette.ink, fontSize: 13.5, fontWeight: '900' },
  time: { color: palette.inkMuted, fontSize: 9 },
  chatBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 5 },
  preview: { color: palette.inkMuted, fontSize: 10.5, flex: 1 },
  profilePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: palette.violetSoft },
  profilePillText: { color: palette.violet, fontSize: 9.5, fontWeight: '900' },
  requestCard: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#FFFFFF', padding: 11, borderRadius: 18, marginTop: 9, borderWidth: 1, borderColor: palette.line },
  requestAvatar: { width: 46, height: 46, borderRadius: 16 },
  requestMeta: { color: palette.inkMuted, fontSize: 8.5, marginTop: 3 },
  decline: { width: 34, height: 34, borderRadius: 14, backgroundColor: palette.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  accept: { width: 34, height: 34, borderRadius: 14, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  back: { width: 39, height: 39, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  emptyList: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 30, paddingBottom: 70 },
  emptyIcon: { width: 62, height: 62, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  emptyTitle: { color: palette.ink, fontSize: 17, fontWeight: '900', marginTop: 12 },
  emptyText: { color: palette.inkMuted, fontSize: 10.5, lineHeight: 16, textAlign: 'center', marginTop: 5 },
});
