import { useCreatorMode } from '../components/ThemedPrimitives';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { ScrollView, Text, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MailboxType, NotificationItem, Partner } from '../types/chat';
import PersonAvatar from '../components/PersonAvatar';
import ReportModal from '../components/ReportModal';
import UserProfileModal from '../components/UserProfileModal';
import { palette, shadow } from '../constants/theme';
import * as api from '../lib/api';

export function EndChatScreen({
  partner,
  conversationId,
  onNext,
  onBack,
  onHome,
  onBlock,
}: {
  partner: Partner;
  conversationId?: string;
  onNext: () => void;
  onBack?: () => void;
  onHome: () => void;
  onBlock?: (partner: Partner) => void | Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const [liked, setLiked] = useState<boolean | null>(null);
  const [rated, setRated] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    void api.getLikes().then((likes) => {
      setLiked(likes.sent.some((item) => item.id === partner.id));
    }).catch(() => {});
  }, [partner.id]);

  const handleLike = (value: boolean) => {
    setLiked(value);
    if (value) {
      void api.likeUser(partner.id, 'like').then((res) => {
        if (res.mutual) Alert.alert('Mutual Like!', `You and ${partner.name} both liked each other.`);
      }).catch(() => {});
    } else void api.unlikeUser(partner.id).catch(() => {});
  };

  const handleBlock = () => {
    if (blocked) return;
    Alert.alert(`Block ${partner.name}?`, 'You can unblock them anytime in Blocked Users.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          setBlocked(true);
          void onBlock?.(partner);
        },
      },
    ]);
  };

  return (
    <View style={[styles.endScreen, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 18 }]}>
      <TouchableOpacity accessibilityLabel="Back" onPress={onBack ?? onHome} style={styles.close}>
        <Ionicons name="close" size={22} color={palette.ink} />
      </TouchableOpacity>
      <View style={styles.endTop}>
        <View style={styles.endAvatarWrap}>
          <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.endAvatar} />
          <View style={styles.endFlower}>
            <Ionicons name="flower" size={18} color="#FFFFFF" />
          </View>
        </View>
        <Text style={styles.endTitle}>How was your chat?</Text>
        <Text style={styles.endBody}>Your private feedback improves future matches and helps keep Bloom comfortable.</Text>
      </View>
      <View style={styles.choiceRow}>
        <TouchableOpacity onPress={() => handleLike(false)} style={[styles.choice, liked === false && styles.passChoice]}>
          <Ionicons name="close" size={25} color={palette.inkSoft} />
          <Text style={styles.choiceTitle}>Pass</Text>
          <Text style={styles.choiceSub}>Don’t connect again</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => handleLike(true)} style={[styles.choice, liked === true && styles.likeChoice]}>
          <Ionicons name="heart" size={25} color={palette.coral} />
          <Text style={styles.choiceTitle}>Like {partner.name}</Text>
          <Text style={styles.choiceSub}>Become friends if mutual</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.rating}>
        <Text style={styles.ratingTitle}>Did you feel comfortable?</Text>
        <View style={styles.thumbRow}>
          <TouchableOpacity onPress={() => setRated(true)} style={[styles.thumb, rated === true && styles.thumbActive]}>
            <Ionicons name="thumbs-up" size={20} color={rated === true ? '#FFFFFF' : palette.mint} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setRated(false)} style={[styles.thumb, rated === false && styles.thumbDown]}>
            <Ionicons name="thumbs-down" size={20} color={rated === false ? '#FFFFFF' : palette.danger} />
          </TouchableOpacity>
        </View>
        <Text style={styles.hiddenNote}>Your answer is private</Text>
      </View>
      <View style={styles.safetyCard}>
        <Ionicons name="shield-checkmark" size={22} color={palette.mint} />
        <View style={{ flex: 1 }}>
          <Text style={styles.safetyTitle}>Safety controls</Text>
          <Text style={styles.safetyBody}>Reports stay confidential and blocked users can be managed in Blocked Users.</Text>
        </View>
      </View>
      <View style={styles.safetyRow}>
        <TouchableOpacity onPress={() => setReportOpen(true)} style={styles.safetyAction}>
          <Ionicons name="flag-outline" size={17} color={palette.danger} />
          <Text style={styles.safetyActionText}>Report</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={handleBlock} style={styles.safetyAction}>
          <Ionicons name={blocked ? 'checkmark-circle' : 'ban-outline'} size={17} color={palette.danger} />
          <Text style={styles.safetyActionText}>{blocked ? 'Blocked' : 'Block'}</Text>
        </TouchableOpacity>
      </View>
      <View style={{ flex: 1 }} />
      <TouchableOpacity onPress={onNext}>
        <LinearGradient colors={['#A52A4D', '#73112D']} style={styles.nextMatch}>
          <Ionicons name="shuffle" size={19} color="#FFFFFF" />
          <Text style={styles.nextMatchText}>Meet someone new</Text>
        </LinearGradient>
      </TouchableOpacity>
      <TouchableOpacity onPress={onHome} style={styles.homeButton}>
        <Text style={styles.homeButtonText}>Back to home</Text>
      </TouchableOpacity>

      <ReportModal
        visible={reportOpen}
        reportedId={partner.id}
        reportedName={partner.name}
        conversationId={conversationId}
        onClose={() => setReportOpen(false)}
        onSubmitted={(alsoBlocked) => {
          if (alsoBlocked) {
            setBlocked(true);
            void onBlock?.(partner);
          }
        }}
      />
    </View>
  );
}

function notifMeta(kind: string): { icon: keyof typeof Ionicons.glyphMap; bg: string; color: string } {
  switch (kind) {
    case 'coins_received':
      return { icon: 'wallet', bg: palette.goldSoft, color: palette.gold };
    case 'creator_mail':
      return { icon: 'sparkles', bg: palette.violetSoft, color: palette.violet };
    case 'general_mail':
      return { icon: 'mail', bg: palette.coralSoft, color: palette.coral };
    case 'dating_mutual':
    case 'dating_like':
      return { icon: 'heart', bg: palette.coralSoft, color: palette.coral };
    case 'friend_request':
    case 'friend_accepted':
      return { icon: 'people', bg: palette.mintSoft, color: palette.mint };
    default:
      return { icon: 'notifications', bg: palette.surfaceAlt, color: palette.coral };
  }
}

export function NotificationsScreen({ onBack, onAllRead, onOpenRequests, onOpenLikes, onOpenMailbox, premium = false, onAddFriend, onUnfriend, onOpenChat, onBlock, onUpgradePremium, onCoinsSent }: {
  onBack: () => void;
  onAllRead?: () => void;
  onOpenRequests?: () => void;
  onOpenLikes?: () => void;
  onOpenMailbox?: (mailbox: MailboxType) => void;
  premium?: boolean;
  onAddFriend?: (partner: Partner) => void | Promise<void>;
  onUnfriend?: (partner: Partner) => void | Promise<void>;
  onOpenChat?: (partner: Partner) => void;
  onBlock?: (partner: Partner) => void | Promise<void>;
  onUpgradePremium?: () => void;
  onCoinsSent?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const creatorMode = useCreatorMode();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<Partner | null>(null);

  const openActorProfile = async (actorId: string | null) => {
    if (!actorId) return;
    try { setSelectedProfile(await api.getUserProfile(actorId)); } catch { Alert.alert('Profile unavailable', 'Please try again.'); }
  };

  const openNotification = (kind: string) => {
    if (kind === 'friend_request') onOpenRequests?.();
    else if (kind === 'dating_like' || kind === 'dating_mutual' || kind === 'friend_accepted') onOpenLikes?.();
    else if (kind === 'general_mail') onOpenMailbox?.('general');
    else if (kind === 'creator_mail') onOpenMailbox?.('creator');
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getNotifications();
      setItems(res.notifications);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [creatorMode]);

  useEffect(() => { void load(); }, [load]);

  const markAllRead = async () => {
    await api.markAllNotificationsRead().catch(() => {});
    setItems((prev) => prev.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
    onAllRead?.();
  };

  const visibleItems = items.filter(item => creatorMode || item.kind !== 'creator_mail');
  return (
    <View style={[styles.notifications, { paddingTop: insets.top + 9 }]}>
      <View style={styles.notificationHeader}>
        <TouchableOpacity accessibilityLabel="Back" onPress={onBack} style={styles.notificationBack}>
          <Ionicons name="arrow-back" size={21} color={palette.ink} />
        </TouchableOpacity>
        <Text style={styles.notificationTitle}>Notifications</Text>
        <TouchableOpacity onPress={() => { void markAllRead(); }}>
          <Text style={styles.markRead}>Mark read</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.emptyNotifications}>
          <Ionicons name="notifications-outline" size={32} color={palette.coral} />
          <Text style={styles.emptyTitle}>Loading notifications…</Text>
        </View>
      ) : visibleItems.length === 0 ? (
        <View style={styles.emptyNotifications}>
          <Ionicons name="notifications-off-outline" size={34} color={palette.coral} />
          <Text style={styles.emptyTitle}>No notifications yet</Text>
          <Text style={styles.emptyBody}>Friend requests, messages, Coin transfers, and Dating Card matches will appear here.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.notificationList} showsVerticalScrollIndicator={false}>
          {visibleItems.map((item) => {
            const meta = notifMeta(item.kind);
            const unread = !item.readAt;
            return (
              <View key={item.id} style={[styles.notificationRow, unread && styles.notificationUnread]}>
                <TouchableOpacity onPress={() => openNotification(item.kind)} activeOpacity={0.8} style={[styles.notificationIcon, { backgroundColor: meta.bg }]}>
                  <Ionicons name={meta.icon} size={20} color={meta.color} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <TouchableOpacity disabled={!item.actorId} onPress={() => { void openActorProfile(item.actorId); }}>
                    <Text style={styles.notificationItemTitle}>{item.title}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openNotification(item.kind)} activeOpacity={0.8}>
                    <Text style={styles.notificationBody}>{item.body}</Text>
                    <Text style={styles.notificationTime}>{new Date(item.createdAt).toLocaleString()}</Text>
                  </TouchableOpacity>
                </View>
                {unread && <View style={styles.unreadDot} />}
              </View>
            );
          })}
        </ScrollView>
      )}
      <UserProfileModal
        partner={selectedProfile}
        visible={selectedProfile !== null}
        premium={premium}
        onClose={() => setSelectedProfile(null)}
        onAddFriend={onAddFriend}
        onUnfriend={onUnfriend}
        onOpenChat={onOpenChat}
        onBlock={onBlock}
        onUpgradePremium={onUpgradePremium}
        onCoinsSent={onCoinsSent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  endScreen: { flex: 1, backgroundColor: palette.canvas, paddingHorizontal: 22 },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-end' },
  endTop: { alignItems: 'center', marginTop: 2 },
  endAvatarWrap: { marginBottom: 15 },
  endAvatar: { width: 82, height: 82, borderRadius: 29 },
  endFlower: { position: 'absolute', right: -6, bottom: -6, width: 30, height: 30, borderRadius: 15, backgroundColor: palette.coral, borderWidth: 3, borderColor: palette.canvas, alignItems: 'center', justifyContent: 'center' },
  endTitle: { color: palette.ink, fontSize: 25, fontWeight: '900' },
  endBody: { color: palette.inkSoft, fontSize: 11, lineHeight: 16, textAlign: 'center', maxWidth: 290, marginTop: 6 },
  choiceRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  choice: { flex: 1, minHeight: 106, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: palette.line, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  passChoice: { borderColor: '#B9AFBC', backgroundColor: palette.surfaceAlt },
  likeChoice: { borderColor: palette.coral, backgroundColor: palette.coralSoft },
  choiceTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '900', marginTop: 5 },
  choiceSub: { color: palette.inkMuted, fontSize: 7.5, textAlign: 'center', marginTop: 3 },
  rating: { alignItems: 'center', marginTop: 20 },
  ratingTitle: { color: palette.ink, fontSize: 11.5, fontWeight: '800' },
  thumbRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  thumb: { width: 46, height: 40, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  thumbActive: { backgroundColor: palette.mint, borderColor: palette.mint },
  thumbDown: { backgroundColor: palette.danger, borderColor: palette.danger },
  hiddenNote: { color: palette.inkMuted, fontSize: 8, marginTop: 6 },
  safetyCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.mintSoft, padding: 13, borderRadius: 18, marginTop: 18 },
  safetyTitle: { color: '#285F4E', fontSize: 10.5, fontWeight: '900' },
  safetyBody: { color: '#5B8A7A', fontSize: 8.5, lineHeight: 12, marginTop: 2 },
  safetyRow: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 16 },
  safetyAction: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  safetyActionText: { color: palette.danger, fontSize: 9.5, fontWeight: '800' },
  nextMatch: { height: 53, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, ...shadow.coral },
  nextMatchText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  homeButton: { alignItems: 'center', padding: 13 },
  homeButtonText: { color: palette.inkSoft, fontSize: 10.5, fontWeight: '800' },
  notifications: { flex: 1, backgroundColor: palette.canvas },
  notificationHeader: { height: 54, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  notificationBack: { width: 39, height: 39, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  notificationTitle: { color: palette.ink, fontSize: 18, fontWeight: '900' },
  markRead: { color: palette.coral, fontSize: 10.5, fontWeight: '900' },
  notificationList: { paddingHorizontal: 18, paddingBottom: 24 },
  notificationRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, minHeight: 74, borderBottomWidth: 1, borderBottomColor: palette.line, paddingVertical: 12, paddingHorizontal: 8, borderRadius: 14 },
  notificationUnread: { backgroundColor: palette.coralSoft },
  notificationIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  notificationItemTitle: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  notificationBody: { color: palette.inkSoft, fontSize: 10, lineHeight: 14, marginTop: 3 },
  notificationTime: { color: palette.inkMuted, fontSize: 8.5, marginTop: 4 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.coral, marginTop: 6 },
  emptyNotifications: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 38 },
  emptyTitle: { color: palette.ink, fontSize: 17, fontWeight: '900', marginTop: 12 },
  emptyBody: { color: palette.inkMuted, fontSize: 10.5, lineHeight: 16, textAlign: 'center', marginTop: 6 },
});
