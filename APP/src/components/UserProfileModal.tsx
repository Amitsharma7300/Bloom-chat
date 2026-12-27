import { useCreatorMode } from './ThemedPrimitives';
import React, { useEffect, useState } from 'react';
import { Alert, AppState, Linking, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, ScrollView, Text, TextInput, TouchableOpacity, View } from './ThemedPrimitives';
import PersonAvatar from './PersonAvatar';
import ReportModal from './ReportModal';
import KeyboardSafeView from './KeyboardSafeView';
import MailTerms from './MailTerms';
import { mailWords, MAIL_WORD_LIMIT } from '../lib/mailPolicy';
import { palette } from '../constants/theme';
import { flagForCountry } from '../lib/location';
import { useScreenProtection } from '../lib/screenProtection';
import { useKeyboard } from '../lib/useKeyboard';
import * as api from '../lib/api';
import type { MailboxType, Partner, UserProfileDetail } from '../types/chat';
import type { CallMode } from './CallOverlay.types';

interface Props {
  partner: Partner | null;
  visible: boolean;
  premium: boolean;
  conversationId?: string;
  isFriend?: boolean;
  friendPending?: boolean;
  audioUnlocked?: boolean;
  videoUnlocked?: boolean;
  onClose: () => void;
  onAddFriend?: (partner: Partner) => void | Promise<void>;
  onUnfriend?: (partner: Partner) => void | Promise<void>;
  onOpenChat?: (partner: Partner, initialCallMode?: CallMode) => void;
  onStartCall?: (mode: CallMode) => void;
  onBlock?: (partner: Partner) => void | Promise<void>;
  onUpgradePremium?: () => void;
  onCoinsSent?: (amount: number) => void;
}

type SubView = 'profile' | 'mail' | 'coins';

export default function UserProfileModal({
  partner,
  visible,
  premium,
  conversationId,
  isFriend = false,
  friendPending = false,
  audioUnlocked = false,
  videoUnlocked = false,
  onClose,
  onAddFriend,
  onUnfriend,
  onOpenChat,
  onStartCall,
  onBlock,
  onUpgradePremium,
  onCoinsSent,
}: Props) {
  const insets = useSafeAreaInsets();
  const creatorMode = useCreatorMode();
  const keyboard = useKeyboard();
  useScreenProtection('profile-modal', visible);

  const [detail, setDetail] = useState<UserProfileDetail | null>(null);
  const [subView, setSubView] = useState<SubView>('profile');
  const [mailType, setMailType] = useState<MailboxType>('general');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');
  const [coinAmount, setCoinAmount] = useState('10');
  const [coinNote, setCoinNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [reload, setReload] = useState(0);
  const [likedByMe, setLikedByMe] = useState(false);

  useEffect(() => {
    if (!creatorMode) setMailType('general');
    if (!visible || !partner) {
      setSubView('profile');
      setMailSubject('');
      setMailBody('');
      setCoinAmount('10');
      setCoinNote('');
      setReportOpen(false);
      setDetail(null);
      setLikedByMe(false);
      return;
    }
    let active = true;
    let latestRequest = 0;
    const loadProfile = async () => {
      const requestId = ++latestRequest;
      setProfileLoading(true); setProfileError('');
      try {
        const profile = await api.getUserProfile(partner.id);
        if (!active || requestId !== latestRequest) return;
        setDetail(profile); setLikedByMe(Boolean(profile.likedKind));
      } catch (error) {
        if (active && requestId === latestRequest) {
          setDetail(null);
          if (error instanceof api.ApiError && [403, 404].includes(error.status)) { onClose(); return; }
          setProfileError('Could not check this profile. Tap Retry.');
        }
      } finally {
        if (active && requestId === latestRequest) setProfileLoading(false);
      }
    };
    void loadProfile();
    const unsubscribe = api.onRelationshipChanged(id => { if (!id || id === partner.id) void loadProfile(); });
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const realtime = api.connectRealtime(event => {
      if (event.type === 'user.deleted' && event.userId === partner.id) { onClose(); return; }
      if (['connected', 'directory.changed', 'data.changed', 'app.active', 'user.deleted'].includes(event.type) && !refreshTimer) {
        refreshTimer = setTimeout(() => { refreshTimer = undefined; if (active) void loadProfile(); }, 180);
      }
    });
    const appState = AppState.addEventListener('change', state => { if (state === 'active') void loadProfile(); });
    return () => { active = false; unsubscribe(); realtime(); if (refreshTimer) clearTimeout(refreshTimer); appState.remove(); };
  }, [visible, partner?.id, isFriend, friendPending, creatorMode, reload]);

  if (!partner) return null;

  const currentDetail = detail?.id === partner.id ? detail : null;
  const person = currentDetail ?? partner;
  const profileReady = Boolean(currentDetail) && !profileLoading;
  const effectiveIsFriend = currentDetail?.isFriend ?? isFriend;
  const effectiveIncoming = !effectiveIsFriend && Boolean(currentDetail?.friendIncoming);
  const effectivePending = !effectiveIsFriend && !effectiveIncoming && (currentDetail?.friendPending ?? friendPending);
  const isCreator = creatorMode && Boolean(person.isCreator);
  const originCountry = person.originCountry || person.country || 'Private';
  const originFlag = person.originFlag || person.flag || flagForCountry(originCountry, person.originCountryCode || person.countryCode);
  const exactLocation = person.locationPrecision === 'exact';
  const locationText = person.locationLabel || (person.city && person.city !== 'Private' ? `${person.city}, ${person.country}` : person.country);
  const distanceText = person.distanceLabel || person.city;

  const openMap = () => {
    if (typeof person.latitude !== 'number' || typeof person.longitude !== 'number') return;
    const url = `https://www.google.com/maps/search/?api=1&query=${person.latitude},${person.longitude}`;
    void Linking.openURL(url).catch(() => Alert.alert('Maps unavailable', 'Could not open maps on this device.'));
  };

  const handleAddFriend = async () => {
    if (effectiveIsFriend || effectivePending || effectiveIncoming || !profileReady || busy) return;
    setBusy(true);
    try {
      if (onAddFriend) await onAddFriend(person); else await api.addFriend(person.id);
      const updatedProfile = await api.getUserProfile(person.id);
      setDetail(updatedProfile);
      if (!updatedProfile.isFriend && !updatedProfile.friendPending) {
        throw new Error('Could not send the friend request. This profile may no longer be available.');
      }
    } catch (error) {
      if (error instanceof api.ApiError && error.code === 'FRIEND_REQUEST_RECEIVED') { setReload(value => value + 1); return; }
      Alert.alert('Friend request not sent', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptFriendRequest = async () => {
    if (!effectiveIncoming || !profileReady || busy) return;
    setBusy(true);
    try {
      await api.acceptFriendRequest(person.id);
      setDetail(previous => previous?.id === person.id ? { ...previous, isFriend: true, friendIncoming: false, friendPending: false } : previous);
    } catch (error) {
      setReload(value => value + 1);
      Alert.alert('Could not accept request', error instanceof Error ? error.message : 'Please try again.');
    } finally { setBusy(false); }
  };

  const handleCancelFriendRequest = async () => {
    if (!effectivePending || busy) return;
    setBusy(true);
    try {
      await api.cancelFriendRequest(person.id);
      setDetail((previous) => previous ? { ...previous, friendPending: false } : previous);
    } catch (error) {
      Alert.alert('Could not unsend request', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnfriend = () => {
    Alert.alert(`Unfriend ${person.name}?`, 'They will be removed from your friends and Chats list.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unfriend',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          void api.unfriendUser(person.id)
            .then(() => {
              setDetail((previous) => previous ? { ...previous, isFriend: false } : previous);
              void onUnfriend?.(person);
            })
            .catch((error) => Alert.alert('Could not unfriend', error instanceof Error ? error.message : 'Please try again.'))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };

  const toggleLike = async () => {
    if (busy) return;
    const next = !likedByMe;
    setBusy(true);
    try {
      if (next) {
        const result = await api.likeUser(person.id, 'like');
        if (result.mutual) Alert.alert('Mutual Like', `You and ${person.name} like each other.`);
      } else {
        await api.unlikeUser(person.id);
      }
      setLikedByMe(next);
      setDetail((previous) => previous ? { ...previous, likedKind: next ? 'like' : null } : previous);
    } catch (error) {
      Alert.alert('Could not update like', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendMail = async () => {
    const trimmed = mailBody.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const sent = await api.sendMail(person.id, trimmed, mailSubject.trim(), mailType);
      if (!sent) return;
      onCoinsSent?.(sent.chargedCoins);
      Alert.alert(
        mailType === 'creator' ? 'Sent to Creator Mailbox' : 'Mail delivered',
        `Your message was delivered to ${person.name}’s ${mailType === 'creator' ? 'Creator Mailbox' : 'Mailbox'}.`
      );
      setMailSubject('');
      setMailBody('');
      setSubView('profile');
    } catch (error) {
      Alert.alert('Mail not sent', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendCoins = async () => {
    const qty = Math.floor(Number(coinAmount));
    if (!Number.isFinite(qty) || qty < 1 || busy) {
      Alert.alert('Invalid amount', 'Enter at least 1 Coin to send.');
      return;
    }
    setBusy(true);
    try {
      const requestId = `send_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      const res = await api.sendCoins({
        recipientId: person.id,
        amount: qty,
        clientRequestId: requestId,
        note: coinNote.trim(),
        conversationId,
      });
      Alert.alert(
        'Coins sent!',
        `You sent ${qty} Coins (₹${qty}) to ${person.name}. Their balance & transfer count (${res.recipientWallet.receivedCount}) updated instantly.`
      );
      onCoinsSent?.(qty);
      setDetail((prev) => prev ? {
        ...prev,
        coinsReceivedCount: res.recipientWallet.receivedCount,
        totalCoinsReceived: res.recipientWallet.totalCoinsReceived,
      } : prev);
      setCoinNote('');
      setSubView('profile');
    } catch (error) {
      Alert.alert('Could not send Coins', error instanceof Error ? error.message : 'Top up Coins or redeem a voucher in your Wallet first.');
    } finally {
      setBusy(false);
    }
  };

  const handleBlock = () => {
    Alert.alert(
      `Block ${person.name}?`,
      'They will no longer be able to chat, mail, or match with you. You can unblock them anytime in Blocked Users.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: () => {
            onClose();
            void onBlock?.(person);
          },
        },
      ]
    );
  };

  return (
    <>
      <Modal
        visible={visible}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => {
          if (subView !== 'profile') setSubView('profile');
          else onClose();
        }}
      >
        <KeyboardSafeView style={styles.shade}>
          <TouchableOpacity style={{ flex: 1 }} onPress={onClose} />
          <View style={[styles.sheet, { paddingBottom: keyboard.visible ? 12 : insets.bottom + 18 }]}>
            <View style={styles.handle} />

            {subView === 'profile' && (
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
                <View style={styles.hero}>
                  <PersonAvatar avatar={person.avatar} gender={person.gender} style={styles.heroImg} />
                  <LinearGradient colors={['transparent', 'rgba(34,8,18,0.92)']} style={StyleSheet.absoluteFill} />
                  <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                    <Ionicons name="close" size={20} color="#FFFFFF" />
                  </TouchableOpacity>
                  <View style={styles.topBadges}>
                    {isCreator && (
                      <View style={styles.creatorBadge}>
                        <Ionicons name="sparkles" size={11} color="#FFF" />
                        <Text style={styles.creatorBadgeText}>CREATOR</Text>
                      </View>
                    )}
                    <View style={styles.statusPill}>
                      <View style={[styles.statusDot, !person.online && styles.offlineDot]} />
                      <Text style={styles.statusText}>{person.online ? 'Online' : person.isDemo ? 'Preview' : 'Member'}</Text>
                    </View>
                  </View>
                  <View style={styles.heroInfo}>
                    <View style={styles.nameRow}>
                      <Text style={styles.heroName}>{person.name}, {person.age}</Text>
                      {person.verified && <Ionicons name="checkmark-circle" size={19} color="#73DDBB" />}
                    </View>
                    <Text style={styles.heroSub}>{person.gender} · {person.language} · {person.bloomId || 'Private ID'}</Text>
                  </View>
                </View>

                {/* Location + Origin & Country Flag side-by-side */}
                <View style={styles.geoRow}>
                  <View style={styles.geoCard}>
                    <View style={styles.geoHead}>
                      <Ionicons name="location" size={15} color={exactLocation ? palette.mint : palette.coral} />
                      <Text style={styles.geoKicker}>LOCATION</Text>
                      {exactLocation && <View style={[styles.precisionTag, styles.exactTag]}>
                        <Text style={[styles.precisionText, styles.exactText]}>EXACT</Text>
                      </View>}
                    </View>
                    <Text style={styles.geoValue} numberOfLines={2}>{locationText}</Text>
                    <Text style={styles.geoSub}>{distanceText}</Text>
                    {exactLocation && typeof person.latitude === 'number' ? (
                      <TouchableOpacity onPress={openMap} style={styles.mapLink}>
                        <Ionicons name="map-outline" size={13} color={palette.mint} />
                        <Text style={styles.mapLinkText}>View exact pin</Text>
                      </TouchableOpacity>
                    ) : !premium ? (
                      <TouchableOpacity onPress={() => { onClose(); onUpgradePremium?.(); }} style={styles.unlockLink}>
                        <Ionicons name="diamond-outline" size={12} color={palette.gold} />
                        <Text style={styles.unlockLinkText}>Exact with Premium</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  <View style={styles.originCard}>
                    <View style={styles.geoHead}>
                      <Ionicons name="globe-outline" size={15} color={palette.violet} />
                      <Text style={styles.geoKicker}>ORIGIN</Text>
                    </View>
                    <Text style={styles.flagBig}>{originFlag}</Text>
                    <Text style={styles.originName} numberOfLines={2}>{originCountry}</Text>
                    {person.originCountryCode ? <Text style={styles.originCode}>{person.originCountryCode}</Text> : null}
                  </View>
                </View>

                {person.about ? <Text style={styles.about}>{person.about}</Text> : null}

                {person.interests.length > 0 && (
                  <View style={styles.interests}>
                    {person.interests.map((item) => (
                      <View key={item} style={styles.interestChip}>
                        <Text style={styles.interestText}>{item}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {detail && detail.totalCoinsReceived > 0 && (
                  <View style={styles.coinStatPill}>
                    <Ionicons name="cash-outline" size={15} color={palette.gold} />
                    <Text style={styles.coinStatText}>
                      {detail.totalCoinsReceived} Coins received across {detail.coinsReceivedCount} transfer{detail.coinsReceivedCount === 1 ? '' : 's'}
                    </Text>
                  </View>
                )}

                {/* Start Interaction: Text Chat, Audio Call, Video Call */}
                <Text style={styles.interactLabel}>START INTERACTION</Text>
                <View style={styles.interactRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Start text chat with ${person.name}`}
                    disabled={!profileReady || busy}
                    onPress={() => {
                      if (conversationId) {
                        onClose();
                        return;
                      }
                      if (effectiveIsFriend && onOpenChat) {
                        onClose();
                        onOpenChat(person);
                        return;
                      }
                      Alert.alert(
                        `Chat with ${person.name}`,
                        effectivePending
                          ? 'Your friend request is pending. Once accepted, you can start a private text chat anytime.'
                          : effectiveIncoming ? 'This person sent you a friend request. Accept it to unlock private text chat.'
                          : 'Send a friend request first to unlock private text chat with this member.',
                        effectivePending
                          ? [{ text: 'OK' }]
                          : [
                              { text: 'Cancel', style: 'cancel' },
                              { text: effectiveIncoming ? 'Accept Request' : 'Add Friend', onPress: () => { void (effectiveIncoming ? handleAcceptFriendRequest() : handleAddFriend()); } },
                            ]
                      );
                    }}
                    style={[styles.interactBtn, styles.interactTextBtn]}
                  >
                    <Ionicons name="chatbubble-ellipses" size={18} color={palette.coral} />
                    <Text style={styles.interactTitle}>Text Chat</Text>
                    <Text style={styles.interactSub}>Open</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Start audio call with ${person.name}`}
                    disabled={!profileReady || busy}
                    onPress={() => {
                      const canCallNow = premium || audioUnlocked;
                      if (conversationId && onStartCall) {
                        onStartCall('Voice');
                        return;
                      }
                      if (effectiveIsFriend && onOpenChat) {
                        onClose();
                        onOpenChat(person, 'Voice');
                        return;
                      }
                      if (!canCallNow) {
                        Alert.alert(
                          'Audio Call — 1 Min Chat or Premium',
                          'Free accounts unlock Audio Call after 1 minute of chatting. Upgrade to Bloom Premium to start Audio Calls immediately without waiting.',
                          [
                            { text: 'Not now', style: 'cancel' },
                            { text: 'Get Premium', onPress: () => { onClose(); onUpgradePremium?.(); } },
                          ]
                        );
                        return;
                      }
                      Alert.alert(
                        `Audio Call ${person.name}`,
                        effectivePending
                          ? 'Friend request pending. As a Premium member, your Audio Call will be ready immediately once they accept.'
                          : effectiveIncoming ? 'Accept this friend request before starting a private audio call.'
                          : 'Add as a friend to place an instant Premium Audio Call.',
                        effectivePending
                          ? [{ text: 'OK' }]
                          : [
                              { text: 'Cancel', style: 'cancel' },
                              { text: effectiveIncoming ? 'Accept Request' : 'Add Friend', onPress: () => { void (effectiveIncoming ? handleAcceptFriendRequest() : handleAddFriend()); } },
                            ]
                      );
                    }}
                    style={[styles.interactBtn, (premium || audioUnlocked) && styles.interactUnlockedBtn]}
                  >
                    <View style={styles.interactIconRow}>
                      <Ionicons name="call" size={18} color={premium || audioUnlocked ? palette.mint : palette.gold} />
                      {!premium && !audioUnlocked && <Ionicons name="lock-closed" size={11} color={palette.gold} />}
                    </View>
                    <Text style={styles.interactTitle}>Audio Call</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Start video call with ${person.name}`}
                    disabled={!profileReady || busy}
                    onPress={() => {
                      const canCallNow = premium || videoUnlocked;
                      if (conversationId && onStartCall) {
                        onStartCall('Video');
                        return;
                      }
                      if (effectiveIsFriend && onOpenChat) {
                        onClose();
                        onOpenChat(person, 'Video');
                        return;
                      }
                      if (!canCallNow) {
                        Alert.alert(
                          'Video Call — 2 Min Chat or Premium',
                          'Free accounts unlock Video Call after 2 minutes of chatting. Upgrade to Bloom Premium to start Video Calls immediately without waiting.',
                          [
                            { text: 'Not now', style: 'cancel' },
                            { text: 'Get Premium', onPress: () => { onClose(); onUpgradePremium?.(); } },
                          ]
                        );
                        return;
                      }
                      Alert.alert(
                        `Video Call ${person.name}`,
                        effectivePending
                          ? 'Friend request pending. As a Premium member, your Video Call will be ready immediately once they accept.'
                          : effectiveIncoming ? 'Accept this friend request before starting a private video call.'
                          : 'Add as a friend to place an instant Premium Video Call.',
                        effectivePending
                          ? [{ text: 'OK' }]
                          : [
                              { text: 'Cancel', style: 'cancel' },
                              { text: effectiveIncoming ? 'Accept Request' : 'Add Friend', onPress: () => { void (effectiveIncoming ? handleAcceptFriendRequest() : handleAddFriend()); } },
                            ]
                      );
                    }}
                    style={[styles.interactBtn, (premium || videoUnlocked) && styles.interactUnlockedBtn]}
                  >
                    <View style={styles.interactIconRow}>
                      <Ionicons name="videocam" size={18} color={premium || videoUnlocked ? palette.mint : palette.gold} />
                      {!premium && !videoUnlocked && <Ionicons name="lock-closed" size={11} color={palette.gold} />}
                    </View>
                    <Text style={styles.interactTitle}>Video Call</Text>
                  </TouchableOpacity>
                </View>

                {/* Primary Actions: Add Friend + Mail a Person right next to it! */}
                <View style={styles.primaryActions}>
                  <TouchableOpacity
                    onPress={() => {
                      if (!profileReady) { setReload(value => value + 1); return; }
                      if (effectiveIsFriend && onOpenChat) {
                        onClose();
                        onOpenChat(person);
                      } else if (effectiveIncoming) {
                        void handleAcceptFriendRequest();
                      } else {
                        void handleAddFriend();
                      }
                    }}
                    disabled={busy || profileLoading || (!profileReady && !profileError) || (profileReady && effectivePending)}
                    style={[styles.primaryBtn, effectiveIsFriend ? styles.friendBtnDone : styles.friendBtn]}
                  >
                    <Ionicons
                      name={effectiveIsFriend ? 'chatbubble-ellipses' : effectiveIncoming ? 'checkmark-circle' : effectivePending ? 'time-outline' : 'person-add'}
                      size={17}
                      color={effectiveIsFriend ? '#FFFFFF' : palette.coral}
                    />
                    <Text style={[styles.primaryBtnText, { color: effectiveIsFriend ? '#FFFFFF' : palette.coral }]}>
                      {busy ? 'Please wait…' : profileLoading || (!profileReady && !profileError) ? 'Checking…' : profileError ? 'Retry' : effectiveIsFriend ? 'Chat' : effectiveIncoming ? 'Accept Request' : effectivePending ? 'Request Sent' : 'Add Friend'}
                    </Text>
                  </TouchableOpacity>

                  {effectiveIsFriend ? (
                    <TouchableOpacity onPress={handleUnfriend} disabled={busy} style={[styles.primaryBtn, styles.unfriendBtn]}>
                      <Ionicons name="person-remove-outline" size={17} color={palette.danger} />
                      <Text style={[styles.primaryBtnText, { color: palette.danger }]}>Unfriend</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={() => { setMailType('general'); setSubView('mail'); }}
                      style={[styles.primaryBtn, styles.mailBtn]}
                    >
                      <Ionicons name="mail" size={17} color="#FFFFFF" />
                      <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>Mail Person</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Separate Creator Mailbox Action for Creator Profiles */}
                {!!profileError && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{profileError}</Text>}
                {profileReady && effectivePending && <TouchableOpacity disabled={busy} onPress={() => { void handleCancelFriendRequest(); }} style={{ paddingVertical: 12 }}>
                  <Text style={{ color: palette.danger, textAlign: 'center' }}>Unsend Request</Text>
                </TouchableOpacity>}
                {isCreator && (
                  <TouchableOpacity
                    onPress={() => { setMailType('creator'); setSubView('mail'); }}
                    style={styles.creatorMailBtn}
                  >
                    <Ionicons name="sparkles" size={17} color="#FFFFFF" />
                    <Text style={styles.creatorMailText}>Send to {person.name}’s Creator Mailbox</Text>
                    <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                )}

                {/* Secondary Actions: Send Coins, Report, Block */}
                <View style={styles.secondaryRow}>
                  <TouchableOpacity onPress={() => { void toggleLike(); }} disabled={busy} style={[styles.secondaryBtn, likedByMe && styles.likeToggleActive]}>
                    <Ionicons name={likedByMe ? 'heart' : 'heart-outline'} size={17} color={palette.coral} />
                    <Text style={[styles.secondaryText, { color: palette.coral }]}>{likedByMe ? 'Unlike' : 'Like'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setSubView('coins')} style={styles.secondaryBtn}>
                    <Ionicons name="wallet-outline" size={18} color={palette.gold} />
                    <Text style={styles.secondaryText}>Send Coins</Text>
                  </TouchableOpacity>

                  <TouchableOpacity onPress={() => setReportOpen(true)} style={[styles.secondaryBtn, styles.reportBtn]}>
                    <Ionicons name="flag-outline" size={18} color={palette.danger} />
                    <Text style={[styles.secondaryText, { color: palette.danger }]}>Report</Text>
                  </TouchableOpacity>

                  <TouchableOpacity onPress={handleBlock} style={[styles.secondaryBtn, styles.reportBtn]}>
                    <Ionicons name="ban-outline" size={18} color={palette.danger} />
                    <Text style={[styles.secondaryText, { color: palette.danger }]}>Block</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}

            {subView === 'mail' && (
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subContent}>
                <View style={styles.subHead}>
                  <TouchableOpacity onPress={() => setSubView('profile')} style={styles.backBtn}>
                    <Ionicons name="arrow-back" size={19} color={palette.ink} />
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.geoKicker}>{mailType === 'creator' ? 'CREATOR MAILBOX' : 'GENERAL MAILBOX'}</Text>
                    <Text style={styles.subTitle}>Mail {person.name}</Text>
                  </View>
                  <TouchableOpacity onPress={onClose} style={styles.backBtn}>
                    <Ionicons name="close" size={19} color={palette.ink} />
                  </TouchableOpacity>
                </View>

                {isCreator && (
                  <View style={styles.mailToggleRow}>
                    <TouchableOpacity onPress={() => setMailType('general')} style={[styles.mailToggle, mailType === 'general' && styles.mailToggleActive]}>
                      <Ionicons name="mail-outline" size={15} color={mailType === 'general' ? '#FFF' : palette.inkSoft} />
                      <Text style={[styles.mailToggleText, mailType === 'general' && { color: '#FFF' }]}>General Mail</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setMailType('creator')} style={[styles.mailToggle, mailType === 'creator' && styles.mailToggleCreator]}>
                      <Ionicons name="sparkles" size={15} color={mailType === 'creator' ? '#FFF' : palette.violet} />
                      <Text style={[styles.mailToggleText, mailType === 'creator' && { color: '#FFF' }]}>Creator Mailbox</Text>
                    </TouchableOpacity>
                  </View>
                )}

                <TextInput
                  value={mailSubject}
                  onChangeText={setMailSubject}
                  placeholder="Subject (optional)"
                  placeholderTextColor={palette.inkMuted}
                  maxLength={120}
                  style={styles.textField}
                />
                <TextInput
                  value={mailBody}
                  onChangeText={setMailBody}
                  placeholder={mailType === 'creator' ? `Write to ${person.name}’s Creator Mailbox...` : `Write a personal mail to ${person.name}...`}
                  placeholderTextColor={palette.inkMuted}
                  multiline
                  maxLength={20000}
                  style={[styles.textField, { minHeight: 120, textAlignVertical: 'top', paddingTop: 12 }]}
                />
                <MailTerms recipientId={person.id} subject={mailSubject} body={mailBody} />
                <TouchableOpacity
                  disabled={busy || !mailBody.trim() || mailWords(mailSubject, mailBody) > MAIL_WORD_LIMIT}
                  onPress={() => { void handleSendMail(); }}
                  style={[styles.sendFullBtn, mailType === 'creator' && { backgroundColor: palette.violet }, (busy || !mailBody.trim() || mailWords(mailSubject, mailBody) > MAIL_WORD_LIMIT) && { opacity: 0.45 }]}
                >
                  <Ionicons name="send" size={17} color="#FFFFFF" />
                  <Text style={styles.sendFullText}>{busy ? 'Sending...' : mailType === 'creator' ? 'Send to Creator Mailbox' : 'Send Mail'}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}

            {subView === 'coins' && (
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.subContent}>
                <View style={styles.subHead}>
                  <TouchableOpacity onPress={() => setSubView('profile')} style={styles.backBtn}>
                    <Ionicons name="arrow-back" size={19} color={palette.ink} />
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.geoKicker}>REAL-VALUE COIN TRANSFER</Text>
                    <Text style={styles.subTitle}>Send Coins to {person.name}</Text>
                  </View>
                  <TouchableOpacity onPress={onClose} style={styles.backBtn}>
                    <Ionicons name="close" size={19} color={palette.ink} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.coinExplain}>
                  1 Coin = ₹1 real trade value. Coins transfer 1:1 instantly and update both transaction ledgers.
                </Text>

                <View style={styles.presetRow}>
                  {['10', '25', '50', '100'].map((val) => (
                    <TouchableOpacity key={val} onPress={() => setCoinAmount(val)} style={[styles.presetChip, coinAmount === val && styles.presetActive]}>
                      <Text style={[styles.presetText, coinAmount === val && { color: '#FFFFFF' }]}>{val} 🪙</Text>
                      <Text style={[styles.presetSub, coinAmount === val && { color: 'rgba(255,255,255,0.85)' }]}>₹{val}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TextInput
                  value={coinAmount}
                  onChangeText={setCoinAmount}
                  keyboardType="number-pad"
                  placeholder="Custom Coins"
                  placeholderTextColor={palette.inkMuted}
                  style={styles.textField}
                />
                <TextInput
                  value={coinNote}
                  onChangeText={setCoinNote}
                  placeholder="Add a note (optional)"
                  placeholderTextColor={palette.inkMuted}
                  maxLength={120}
                  style={styles.textField}
                />

                <TouchableOpacity
                  disabled={busy || Number(coinAmount) < 1}
                  onPress={() => { void handleSendCoins(); }}
                  style={[styles.sendFullBtn, { backgroundColor: palette.gold }, (busy || Number(coinAmount) < 1) && { opacity: 0.45 }]}
                >
                  <Ionicons name="cash-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.sendFullText}>{busy ? 'Transferring...' : `Send ${Number(coinAmount) || 0} Coins (₹${Number(coinAmount) || 0})`}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </KeyboardSafeView>
      </Modal>

      <ReportModal
        visible={reportOpen}
        reportedId={person.id}
        reportedName={person.name}
        conversationId={conversationId}
        onClose={() => setReportOpen(false)}
        onSubmitted={(blocked) => {
          if (blocked) {
            onClose();
            void onBlock?.(person);
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(18,10,22,0.58)' },
  sheet: { maxHeight: '90%', backgroundColor: palette.canvas, borderTopLeftRadius: 29, borderTopRightRadius: 29, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 10 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 12 },
  hero: { height: 225, borderRadius: 23, overflow: 'hidden', backgroundColor: palette.surfaceAlt },
  heroImg: { width: '100%', height: '100%' },
  closeBtn: { position: 'absolute', top: 12, right: 12, width: 35, height: 35, borderRadius: 18, backgroundColor: 'rgba(20,10,20,0.6)', alignItems: 'center', justifyContent: 'center' },
  topBadges: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', gap: 6 },
  creatorBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#8E1838', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 },
  creatorBadgeText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.6 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(20,10,20,0.62)', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#54E3B6' },
  offlineDot: { backgroundColor: '#B8ACB5' },
  statusText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '800' },
  heroInfo: { position: 'absolute', left: 14, right: 14, bottom: 14 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroName: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.78)', fontSize: 10, marginTop: 3 },

  geoRow: { flexDirection: 'row', gap: 9, marginTop: 12 },
  geoCard: { flex: 1.55, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 18, padding: 12 },
  originCard: { flex: 1, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 18, padding: 12, alignItems: 'center', justifyContent: 'center' },
  geoHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  geoKicker: { color: palette.inkMuted, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  precisionTag: { marginLeft: 'auto', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  exactTag: { backgroundColor: palette.mintSoft },
  approxTag: { backgroundColor: palette.goldSoft },
  precisionText: { fontSize: 7.5, fontWeight: '900' },
  exactText: { color: '#285F4E' },
  approxText: { color: '#8F6A21' },
  geoValue: { color: palette.ink, fontSize: 12, fontWeight: '900', marginTop: 7 },
  geoSub: { color: palette.inkMuted, fontSize: 9.5, marginTop: 3 },
  mapLink: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 7 },
  mapLinkText: { color: palette.mint, fontSize: 9.5, fontWeight: '900' },
  unlockLink: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 7 },
  unlockLinkText: { color: palette.gold, fontSize: 9.5, fontWeight: '900' },
  flagBig: { fontSize: 30, marginTop: 4 },
  originName: { color: palette.ink, fontSize: 11.5, fontWeight: '900', textAlign: 'center', marginTop: 3 },
  originCode: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '800', marginTop: 1 },

  about: { color: palette.inkSoft, fontSize: 11.5, lineHeight: 17, marginTop: 12 },
  interests: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  interestChip: { backgroundColor: palette.violetSoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 13 },
  interestText: { color: palette.violet, fontSize: 9, fontWeight: '800' },
  coinStatPill: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: palette.goldSoft, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, marginTop: 11 },
  coinStatText: { color: '#8F6A21', fontSize: 10, fontWeight: '800', flex: 1 },

  interactLabel: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 1, marginTop: 14, marginBottom: 7 },
  interactRow: { flexDirection: 'row', gap: 8 },
  interactBtn: { flex: 1, minHeight: 74, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 6, gap: 3 },
  interactTextBtn: { backgroundColor: palette.coralSoft, borderColor: '#FFC4D0' },
  interactUnlockedBtn: { backgroundColor: palette.mintSoft, borderColor: '#B5E4D3' },
  interactIconRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  interactTitle: { color: palette.ink, fontSize: 10.5, fontWeight: '900', marginTop: 2 },
  interactSub: { color: palette.inkMuted, fontSize: 8, fontWeight: '800' },

  primaryActions: { flexDirection: 'row', gap: 9, marginTop: 11 },
  primaryBtn: { flex: 1, height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  friendBtn: { backgroundColor: palette.coralSoft, borderWidth: 1, borderColor: '#FFB3C0' },
  friendBtnPending: { backgroundColor: palette.mintSoft, borderWidth: 1, borderColor: '#A9DFC9' },
  friendBtnDone: { backgroundColor: palette.coral },
  mailBtn: { backgroundColor: palette.violet },
  unfriendBtn: { backgroundColor: '#FFE9ED', borderWidth: 1, borderColor: '#F6C8D3' },
  primaryBtnText: { fontSize: 11.5, fontWeight: '900' },

  creatorMailBtn: { marginTop: 9, height: 45, borderRadius: 22, backgroundColor: '#6D2943', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  creatorMailText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900', flex: 1, textAlign: 'center' },

  secondaryRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  secondaryBtn: { flex: 1, height: 44, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  likeToggleActive: { backgroundColor: palette.coralSoft, borderColor: '#FFC4D0' },
  reportBtn: { backgroundColor: '#FFE9ED', borderColor: '#F6C8D3' },
  secondaryText: { color: palette.ink, fontSize: 10.5, fontWeight: '900' },

  subContent: { paddingHorizontal: 18, paddingBottom: 10 },
  subHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  subTitle: { color: palette.ink, fontSize: 18, fontWeight: '900', marginTop: 2 },
  mailToggleRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  mailToggle: { flex: 1, height: 40, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  mailToggleActive: { backgroundColor: palette.coral, borderColor: palette.coral },
  mailToggleCreator: { backgroundColor: palette.violet, borderColor: palette.violet },
  mailToggleText: { color: palette.inkSoft, fontSize: 10.5, fontWeight: '800' },
  textField: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, borderRadius: 15, paddingHorizontal: 13, minHeight: 46, color: palette.ink, fontSize: 12, marginBottom: 10 },
  sendFullBtn: { height: 50, borderRadius: 25, backgroundColor: palette.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4 },
  sendFullText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  coinExplain: { color: palette.inkSoft, fontSize: 11, lineHeight: 16, marginBottom: 12 },
  presetRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  presetChip: { flex: 1, paddingVertical: 10, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center' },
  presetActive: { backgroundColor: palette.gold, borderColor: palette.gold },
  presetText: { color: palette.ink, fontSize: 12, fontWeight: '900' },
  presetSub: { color: palette.inkMuted, fontSize: 9, fontWeight: '800', marginTop: 2 },
});
