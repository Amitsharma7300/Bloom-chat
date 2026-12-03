import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BloomLogo from '../components/BloomLogo';
import { palette, shadow } from '../constants/theme';
import { Partner } from '../types/chat';
import PersonAvatar from '../components/PersonAvatar';
import UserProfileModal from '../components/UserProfileModal';
import type { ChatMode } from '../types/chat';
import type { CallMode } from '../components/CallOverlay.types';

interface Props {
  premium: boolean;
  theme?: 'light' | 'dark';
  points: number;
  coins?: number;
  unreadNotifications?: number;
  people?: Partner[];
  approvedFriendIds?: string[];
  outgoingRequests?: string[];
  onOpenMenu: () => void;
  onToggleTheme?: () => void;
  onStartChat: (mode: ChatMode) => void;
  onOpenNotifications: () => void;
  onOpenNearby?: () => void;
  onOpenDating?: () => void;
  onOpenHistory?: () => void;
  onOpenWallet?: () => void;
  onOpenFaq?: () => void;
  onAddFriend?: (partner: Partner) => void | Promise<void>;
  onOpenChat?: (partner: Partner, initialCallMode?: CallMode) => void;
  onBlock?: (partner: Partner) => void | Promise<void>;
  onUpgradePremium?: () => void;
  onCoinsSent?: () => void;
}

export default function HomeScreen({
  premium,
  theme = 'light',
  unreadNotifications = 0,
  people = [],
  approvedFriendIds = [],
  outgoingRequests = [],
  onOpenMenu,
  onToggleTheme,
  onStartChat,
  onOpenNotifications,
  onOpenWallet,
  onAddFriend,
  onOpenChat,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const [selectedPerson, setSelectedPerson] = useState<Partner | null>(null);
  const onlinePeople = people.filter((person) => person.online);
  const featuredPeople = onlinePeople.length ? onlinePeople : people;
  const isDark = theme === 'dark';

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 10 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.topbar}>
          <View style={styles.topbarLeft}>
            <TouchableOpacity accessibilityLabel="Open menu" onPress={onOpenMenu} style={styles.roundButton}>
              <Ionicons name="menu" size={23} color={palette.ink} />
            </TouchableOpacity>
            <BloomLogo compact />
          </View>
          {/* Exact Topbar Order: 1. Dark Mode Switch · 2. Coin Wallet Symbol · 3. Notifications */}
          <View style={styles.topbarRight}>
            <TouchableOpacity
              accessibilityRole="switch"
              accessibilityState={{ checked: isDark }}
              accessibilityLabel={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              onPress={onToggleTheme}
              activeOpacity={0.82}
              style={[styles.themeSwitch, isDark && styles.themeSwitchDark]}
            >
              <Ionicons name={isDark ? 'moon' : 'sunny'} size={15} color={isDark ? '#F9D58B' : palette.gold} />
              <View style={[styles.switchKnob, isDark && styles.switchKnobOn]} />
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open Coin Wallet"
              onPress={onOpenWallet}
              activeOpacity={0.82}
              style={styles.roundButton}
            >
              <Ionicons name="wallet-outline" size={20} color={palette.coral} />
            </TouchableOpacity>

            <TouchableOpacity accessibilityLabel="Notifications" onPress={onOpenNotifications} style={styles.roundButton}>
              <Ionicons name="notifications-outline" size={21} color={palette.ink} />
              {unreadNotifications > 0 && <View style={styles.badgeDot} />}
            </TouchableOpacity>
          </View>
        </View>

        {/* 1. Good conversations tagline stays at the top */}
        <View style={styles.welcomeRow}>
          <View>
            <Text style={styles.eyebrow}>{onlinePeople.length ? `${onlinePeople.length} MEMBERS ONLINE` : 'BLOOM COMMUNITY'}</Text>
            <Text style={styles.title}>Good conversations{`\n`}start here.</Text>
          </View>
        </View>

        {/* 2. Choose your way to connect moved UP right below the tagline */}
        <View style={styles.sectionHeadTop}>
          <Text style={styles.sectionTitle}>Choose your way to connect</Text>
          <Text style={styles.sectionHint}>{premium ? 'Instant calls · Premium' : 'Text free · Calls after 3m / 5m'}</Text>
        </View>
        <View style={styles.featureRow}>
          {[
            ['chatbubble-ellipses', 'Text', 'Free chat'],
            ['call', 'Voice', premium ? 'Instant · Premium' : '3 min chat or Premium'],
            ['videocam', 'Video', premium ? 'Instant · Premium' : '5 min chat or Premium'],
          ].map(([icon, title, detail], index) => (
            <TouchableOpacity
              key={title}
              accessibilityRole="button"
              accessibilityLabel={`Start ${title.toLowerCase()} chat`}
              onPress={() => onStartChat(title as ChatMode)}
              activeOpacity={0.78}
              style={styles.feature}
            >
              <View style={[styles.featureIcon, index > 0 && styles.featureIconPremium]}>
                <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={21} color={index > 0 ? palette.gold : palette.coral} />
              </View>
              <Text style={styles.featureTitle}>{title}</Text>
              <Text style={styles.featureDetail}>{detail}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* 3. Find a match box placed below Choose your way */}
        <LinearGradient colors={['#2A0B17', '#6C1936', '#8E1838']} style={styles.hero}>
          <View style={styles.glowOne} />
          <View style={styles.glowTwo} />
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>Live matching</Text>
          </View>
          <Text style={styles.heroTitle}>Meet someone new,{`\n`}right now.</Text>
          <Text style={styles.heroBody}>
            {premium
              ? 'Random matching is free. Your Bloom Premium unlocks instant audio & video calls.'
              : 'Text chat is free. Audio unlocks after 3 minutes and video after 5 minutes. Premium starts calls immediately.'}
          </Text>
          <View style={styles.faceStack}>
            {featuredPeople.slice(0, 4).map((person, index) => (
              <PersonAvatar key={person.id} avatar={person.avatar} gender={person.gender} style={[styles.face, { marginLeft: index ? -9 : 0, zIndex: 5 - index }]} />
            ))}
            <View style={styles.more}>
              <Text style={styles.moreText}>{onlinePeople.length ? `+${onlinePeople.length}` : 'NEW'}</Text>
            </View>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Start a new chat" onPress={() => onStartChat('Text')} activeOpacity={0.86} style={shadow.coral}>
            <LinearGradient colors={['#F06482', '#A52A4D']} style={styles.startButton}>
              <Ionicons name="chatbubbles" size={21} color="#FFF" />
              <Text style={styles.startText}>Find a match</Text>
              <Ionicons name="arrow-forward" size={20} color="#FFF" />
            </LinearGradient>
          </TouchableOpacity>
          <Text style={styles.privateLine}>
            <Ionicons name="lock-closed" size={11} /> Private ID • Block & report • Leave anytime
          </Text>
        </LinearGradient>

        {/* 4. Featured / Online members stays as it is */}
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>{onlinePeople.length ? 'Online now' : 'Featured members'}</Text>
          <View style={styles.liveLabel}>
            <View style={styles.liveDot} />
            <Text style={styles.liveLabelText}>{onlinePeople.length ? 'Live' : 'Active'}</Text>
          </View>
        </View>
        {featuredPeople.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.people}>
            {featuredPeople.slice(0, 6).map((person) => (
              <TouchableOpacity key={person.id} onPress={() => setSelectedPerson(person)} activeOpacity={0.86} style={styles.personCard}>
                <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.personImage} />
                <LinearGradient colors={['transparent', 'rgba(28,8,16,0.9)']} style={StyleSheet.absoluteFill} />
                <View style={styles.flagBadge}>
                  <Text style={{ fontSize: 13 }}>{person.originFlag || person.flag}</Text>
                </View>
                <View style={styles.personInfo}>
                  <Text style={styles.personName}>{person.name}, {person.age}</Text>
                  <Text style={styles.personMeta}>{person.city} · {person.language}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : (
          <View style={styles.emptyPeople}>
            <Ionicons name="people-outline" size={22} color={palette.coral} />
            <Text style={styles.emptyPeopleText}>No other members are online right now.</Text>
          </View>
        )}
      </ScrollView>

      <UserProfileModal
        partner={selectedPerson}
        visible={selectedPerson !== null}
        premium={premium}
        isFriend={selectedPerson ? approvedFriendIds.includes(selectedPerson.id) : false}
        friendPending={selectedPerson ? outgoingRequests.includes(selectedPerson.id) : false}
        onClose={() => setSelectedPerson(null)}
        onAddFriend={onAddFriend}
        onOpenChat={onOpenChat}
        onBlock={onBlock}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  content: { paddingHorizontal: 18, paddingBottom: 28 },
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  topbarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topbarRight: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderWidth: 1, borderColor: palette.line },
  themeSwitch: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 9, borderRadius: 18, backgroundColor: '#FFF', borderWidth: 1, borderColor: palette.line },
  themeSwitchDark: { backgroundColor: '#3B2638', borderColor: '#594653' },
  switchKnob: { width: 14, height: 14, borderRadius: 7, backgroundColor: palette.line },
  switchKnobOn: { backgroundColor: palette.coral },
  badgeDot: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4, backgroundColor: palette.coral, borderWidth: 1.5, borderColor: '#FFF' },
  welcomeRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 18, marginBottom: 12 },
  eyebrow: { color: palette.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: palette.ink, fontSize: 28, lineHeight: 32, fontWeight: '900', letterSpacing: -0.8, marginTop: 5 },
  sectionHeadTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  sectionTitle: { color: palette.ink, fontSize: 15, fontWeight: '900' },
  sectionHint: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '700' },
  featureRow: { flexDirection: 'row', gap: 8, marginBottom: 18 },
  feature: { flex: 1, minHeight: 92, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF', borderRadius: 19, borderWidth: 1, borderColor: palette.line },
  featureIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  featureIconPremium: { backgroundColor: palette.goldSoft },
  featureTitle: { color: palette.ink, fontSize: 10.5, fontWeight: '900', marginTop: 6 },
  featureDetail: { color: palette.inkMuted, fontSize: 7.5, marginTop: 2 },
  hero: { borderRadius: 29, padding: 19, overflow: 'hidden', ...shadow.card },
  glowOne: { position: 'absolute', width: 190, height: 190, borderRadius: 95, borderWidth: 35, borderColor: 'rgba(255,255,255,0.05)', right: -72, top: -67 },
  glowTwo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(255,199,214,0.07)', left: -48, bottom: -55 },
  livePill: { alignSelf: 'flex-start', flexDirection: 'row', gap: 6, alignItems: 'center', borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.1)' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#54E3B6' },
  liveText: { color: 'rgba(255,255,255,0.82)', fontSize: 8.5, fontWeight: '800' },
  heroTitle: { color: '#FFF', fontSize: 25, lineHeight: 29, fontWeight: '900', letterSpacing: -0.5, marginTop: 14 },
  heroBody: { color: 'rgba(255,255,255,0.72)', fontSize: 10.5, lineHeight: 15, maxWidth: 300, marginTop: 7 },
  faceStack: { flexDirection: 'row', alignItems: 'center', marginTop: 15, marginBottom: 17 },
  face: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: '#FFF' },
  more: { width: 38, height: 38, borderRadius: 19, marginLeft: -9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 2, borderColor: '#FFF' },
  moreText: { color: '#FFF', fontSize: 8, fontWeight: '900' },
  startButton: { height: 54, borderRadius: 27, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 9 },
  startText: { color: '#FFF', fontSize: 14, fontWeight: '900', flex: 1, textAlign: 'center' },
  privateLine: { color: 'rgba(255,255,255,0.6)', fontSize: 8.5, textAlign: 'center', marginTop: 10 },
  liveLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  liveLabelText: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '800' },
  people: { gap: 10, paddingRight: 8 },
  personCard: { width: 140, height: 176, borderRadius: 20, overflow: 'hidden', backgroundColor: palette.surfaceAlt },
  personImage: { width: '100%', height: '100%' },
  flagBadge: { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(20,10,20,0.55)', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 10 },
  personInfo: { position: 'absolute', left: 10, right: 10, bottom: 10 },
  personName: { color: '#FFF', fontSize: 11.5, fontWeight: '900' },
  personMeta: { color: 'rgba(255,255,255,0.68)', fontSize: 7.5, marginTop: 3 },
  emptyPeople: { minHeight: 78, borderRadius: 18, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  emptyPeopleText: { flex: 1, color: palette.inkSoft, fontSize: 10.5, lineHeight: 15 },
});
