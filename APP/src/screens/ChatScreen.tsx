import { callAccess } from '../lib/callAccess';
import { isChatAtBottom, oneViewLabel } from '../lib/chatPresentation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Modal, Platform, StyleSheet } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import ChatVideo from '../components/ChatVideo';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from '../components/ThemedPrimitives';
import { Ionicons } from '../components/ThemedPrimitives';
import { LinearGradient } from '../components/ThemedPrimitives';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatMessage, ChatMode, Gender, Partner, SessionUser } from '../types/chat';
import { palette, shadow } from '../constants/theme';
import * as api from '../lib/api';
import PersonAvatar from '../components/PersonAvatar';
import CallOverlay from '../components/CallOverlay';
import UserProfileModal from '../components/UserProfileModal';
import ReportModal from '../components/ReportModal';
import { useScreenProtection } from '../lib/screenProtection';
import { useKeyboard } from '../lib/useKeyboard';
import { flagForCountry } from '../lib/location';
import type { CallMode, CallRequest, IncomingCall } from '../components/CallOverlay.types';
import BloomingMatchOverlay from '../components/BloomingMatchOverlay';
import type { MatchPreference } from '../components/MatchPreferenceModal';


const ICEBREAKERS = [
  { emoji: '🌍', text: 'If you could travel anywhere this year, where would you go?' },
  { emoji: '🍕', text: 'Pizza or biryani for the rest of your life?' },
  { emoji: '🎵', text: 'What song have you been listening to on repeat?' },
  { emoji: '🎬', text: 'What movie could you watch again and again?' },
  { emoji: '☕', text: 'Coffee, tea, or something else?' },
  { emoji: '🐾', text: 'What animal would you choose as a pet?' },
  { emoji: '✨', text: 'What small thing always makes your day better?' },
  { emoji: '🍳', text: 'What is your favorite thing to eat?' },
  { emoji: '📚', text: 'What book or story stayed with you?' },
  { emoji: '🎮', text: 'What game do you never get bored of?' },
  { emoji: '🌅', text: 'Are you more of a sunrise or sunset person?' },
  { emoji: '🧳', text: 'What is the best trip you have ever taken?' },
  { emoji: '🎤', text: 'If you had to sing karaoke, what would you pick?' },
  { emoji: '🍰', text: 'What dessert could you never say no to?' },
  { emoji: '🦸', text: 'If you had one superpower for a day, what would it be?' },
  { emoji: '💡', text: 'What is something new you would love to learn?' },
  { emoji: '🏖️', text: 'Perfect day off: beach, mountains, or at home?' },
  { emoji: '😂', text: 'What is the funniest thing that happened to you recently?' },
  { emoji: '🌙', text: 'What do you like doing on a quiet evening?' },
  { emoji: '🎁', text: 'What is the best gift you have ever received?' },
];

interface Message { id: string; mine: boolean; text: string; time: string; type: ChatMessage['type']; oneView: boolean; viewedAt: string | null; }
interface Props {
  partner: Partner;
  conversationId: string;
  conversationCreatedAt?: string;
  currentUserId: string;
  currentUserAvatar?: string;
  currentUserGender: Gender;
  mode: ChatMode;
  randomMatch?: boolean;
  searchingNext: boolean;
  strangerLeft: boolean;
  matchingMode: ChatMode;
  matchPreference: MatchPreference;
  onFindNextMatch: () => Promise<Partner | null>;
  onCancelNextSearch: () => void;
  onNextMatchFound: (partner: Partner) => void;
  topic: string;
  initialCallMode?: CallMode;
  directCallUnlocked?: CallMode | null;
  onInitialCallHandled?: () => void;
  incomingCall?: IncomingCall | null;
  onIncomingCallHandled?: () => void;
  premium?: boolean;
  points?: number;
  isFriend?: boolean;
  friendPending?: boolean;
  onAddFriend?: () => void | Promise<void>;
  onSharePoints?: (amount: number) => void | Promise<void>;
  onPremium?: () => void;
  onBlock?: () => void | Promise<void>;
  onUserUpdate?: (user: SessionUser) => void;
  onCoinsSent?: () => void;
  onBack?: () => void;
  onEnd: () => void;
  onNext: () => void;
  onStartChat: () => void;
}
type Sheet = 'icebreaker' | 'media' | null;

function formatTimer(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function ChatScreen({
  partner,
  conversationId,
  conversationCreatedAt,
  currentUserId,
  currentUserAvatar,
  currentUserGender,
  mode,
  randomMatch = false,
  searchingNext,
  strangerLeft,
  matchingMode,
  matchPreference,
  onFindNextMatch,
  onCancelNextSearch,
  onNextMatchFound,
  topic,
  initialCallMode,
  directCallUnlocked = null,
  onInitialCallHandled,
  incomingCall,
  onIncomingCallHandled,
  premium = false,
  points = 0,
  isFriend = false,
  friendPending = false,
  onAddFriend,
  onSharePoints: _onSharePoints,
  onPremium,
  onBlock,
  onUserUpdate: _onUserUpdate,
  onCoinsSent,
  onBack,
  onEnd,
  onNext,
  onStartChat,
}: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  // Dedicated screenshot protection for chats, One View messages, and shared images
  useScreenProtection(`chat-${conversationId}`, true);

  const scrollRef = useRef<import('react-native').ScrollView>(null);
  const followLatest = useRef(true);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const jumpToLatest = () => {
    followLatest.current = true;
    setShowScrollDown(false);
    scrollRef.current?.scrollToEnd({ animated: false });
  };
  useEffect(() => {
    followLatest.current = true;
    setShowScrollDown(false);
  }, [conversationId]);
  useEffect(() => {
    if (!keyboard.visible || !followLatest.current) return;
    const t = setTimeout(() => { if (followLatest.current) scrollRef.current?.scrollToEnd({ animated: false }); }, 80);
    return () => clearTimeout(t);
  }, [keyboard.visible]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [icebreakerOptions, setIcebreakerOptions] = useState(ICEBREAKERS);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(mode === 'Video');
  const [revealed, setRevealed] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [callRequest, setCallRequest] = useState<CallRequest | null>(null);
  const [oneView, setOneView] = useState(false);
  const [oneViewContent, setOneViewContent] = useState<{ text: string; image: string | null; video?: string | null; once?: boolean } | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<{ uri: string; base64: string } | null>(null);
  const openingOneView = useRef(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partnerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track conversation start time for 3-min Audio & 5-min Video call unlock
  const [startedAtMs, setStartedAtMs] = useState<number>(() =>
    conversationCreatedAt ? Date.parse(conversationCreatedAt) : Date.now()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const { elapsedSeconds, audioRemaining, videoRemaining, audioUnlocked, videoUnlocked } = callAccess(startedAtMs, premium, directCallUnlocked, nowMs);

  // Trigger immediate call when launched from profile Audio/Video Call action
  useEffect(() => {
    if (!initialCallMode) return;
    if (initialCallMode === 'Voice' && audioUnlocked) {
      setCallRequest({ id: Date.now(), mode: 'Voice' });
      onInitialCallHandled?.();
    } else if (initialCallMode === 'Video' && videoUnlocked) {
      setCallRequest({ id: Date.now(), mode: 'Video' });
      onInitialCallHandled?.();
    }
  }, [audioUnlocked, initialCallMode, onInitialCallHandled, videoUnlocked]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setOneViewContent(null);
    });
    return () => subscription.remove();
  }, []);

  const toLocalMessage = useCallback(
    (message: ChatMessage): Message => ({
      id: message.id,
      mine: message.senderId === currentUserId,
      text: message.text,
      type: message.type,
      oneView: Boolean(message.oneView),
      viewedAt: message.viewedAt ?? null,
      time: new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }),
    [currentUserId]
  );

  useEffect(() => {
    let active = true;
    void api.getConversationDetails(conversationId).then((details) => {
      if (!active) return;
      setMessages(details.messages.map(toLocalMessage));
      void api.markConversationRead(conversationId).catch(() => {});
      if (details.conversationCreatedAt) {
        const parsed = Date.parse(details.conversationCreatedAt);
        if (!Number.isNaN(parsed)) setStartedAtMs(parsed);
      }
    }).catch(() => {});

    const disconnect = api.connectRealtime((event) => {
      if (event.type === 'connected' || event.type === 'app.active') {
        void api.getConversationDetails(conversationId).then(details => {
          if (!active) return;
          setMessages(details.messages.map(toLocalMessage));
          void api.markConversationRead(conversationId).catch(() => {});
        }).catch(() => {});
      }
      if (event.type === 'message.created' && event.message?.conversationId === conversationId) {
        setPartnerTyping(false);
        setMessages((current) =>
          current.some((item) => item.id === event.message.id) ? current : [...current, toLocalMessage(event.message)]
        );
      }
      if (event.type === 'message.viewed' && event.conversationId === conversationId) {
        setMessages((current) =>
          current.map((item) => (item.id === event.messageId ? { ...item, viewedAt: event.at } : item))
        );
      }
      if (event.type === 'call.locked' && event.conversationId === conversationId && event.action !== 'renegotiation') {
        setCallRequest(null);
        Alert.alert(
          event.mode === 'Video' ? 'Video Call Locked' : 'Audio Call Locked',
          event.error ||
            (event.mode === 'Video'
              ? 'Video calls unlock after 2 minutes of chatting, or upgrade to Premium to call immediately.'
              : 'Audio calls unlock after 1 minute of chatting, or upgrade to Premium to call immediately.'),
          [
            { text: 'Keep Chatting', style: 'cancel' },
            { text: 'Get Premium', onPress: () => onPremium?.() },
          ]
        );
      }
      if (event.type === 'typing.start' && event.conversationId === conversationId && event.fromUserId === partner.id) {
        setPartnerTyping(true);
        if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
        partnerTypingTimeoutRef.current = setTimeout(() => setPartnerTyping(false), 4000);
      }
      if (event.type === 'typing.stop' && event.conversationId === conversationId && event.fromUserId === partner.id) {
        setPartnerTyping(false);
      }
    });
    return () => {
      active = false;
      if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
      disconnect();
    };
  }, [conversationId, partner.id, toLocalMessage]);

  // If user tapped Voice/Video on Home, inform them clearly about the 3m/5m unlock instead of auto-dialing immediately
  useEffect(() => {
    if (!initialCallMode) return;
    if (initialCallMode === 'Voice' && audioUnlocked) {
      setCallRequest({ id: Date.now(), mode: 'Voice' });
    } else if (initialCallMode === 'Video' && videoUnlocked) {
      setCallRequest({ id: Date.now(), mode: 'Video' });
    }
  }, [initialCallMode]); // intentionally run only on mount

  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), 3800);
    return () => clearTimeout(timer);
  }, []);

  const handleInputChange = (val: string) => {
    setInput(val);
    if (val.trim().length > 0) {
      api.sendRealtime({ type: 'typing.start', conversationId, targetUserId: partner.id });
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        api.sendRealtime({ type: 'typing.stop', conversationId, targetUserId: partner.id });
      }, 2500);
    }
  };

  const send = () => {
    if (searchingNext || strangerLeft) return;
    const value = input.trim();
    if (!value || sending) return;
    setInput('');
    setSending(true);
    api.sendRealtime({ type: 'typing.stop', conversationId, targetUserId: partner.id });
    void api.sendMessage(conversationId, 'text', value, {}, oneView)
      .then((message) => {
        setMessages((current) => (current.some((item) => item.id === message.id) ? current : [...current, toLocalMessage(message)]));
        setOneView(false);
      })
      .catch((error) => {
        setInput(value);
        Alert.alert('Message not sent', error instanceof Error ? error.message : 'Please try again.');
      })
      .finally(() => setSending(false));
  };

  const openOneView = (message: Message) => {
    if (message.mine || !message.oneView || message.viewedAt || openingOneView.current) return;
    openingOneView.current = true;
    void api.viewOneViewMessage(conversationId, message.id)
      .then((payload) => {
        setMessages((current) =>
          current.map((item) => (item.id === message.id ? { ...item, viewedAt: new Date().toISOString() } : item))
        );
        if (AppState.currentState === 'active') setOneViewContent({ text: payload.text, image: payload.image, video: payload.video, once: true });
      })
      .catch((error) => {
        const unavailable = error instanceof api.ApiError && (error.status === 410 || error.status === 404);
        if (unavailable) {
          setMessages((current) =>
            current.map((item) => (item.id === message.id ? { ...item, viewedAt: new Date().toISOString() } : item))
          );
        }
        Alert.alert(
          unavailable ? 'No longer available' : 'Could not open One View',
          unavailable ? 'This One View message has already been opened or expired.' : 'Check your connection and try again.'
        );
      })
      .finally(() => { openingOneView.current = false; });
  };

  const shareImage = async (source: 'camera' | 'library') => {
    closeSheet();
    try {
      const permission = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', source === 'camera' ? 'Allow camera access to take a photo.' : 'Allow photo access to share a picture.');
        return;
      }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.65, allowsEditing: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, allowsEditing: true });
      if (result.canceled || !result.assets[0]?.uri) return;
      const photo = await ImageManipulator.manipulateAsync(
        result.assets[0].uri,
        [{ resize: { width: 1280 } }],
        { format: ImageManipulator.SaveFormat.JPEG, base64: true, compress: 0.65 }
      );
      if (!photo.base64) throw new Error('Photo processing failed');
      setPendingPhoto({ uri: photo.uri, base64: photo.base64 });
    } catch (error) {
      Alert.alert('Photo not sent', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const shareVideo = async () => {
    closeSheet();
    if (sending) return;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { Alert.alert('Permission needed', 'Allow video access to share a video.'); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'] });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return;
      let size = asset.fileSize ?? asset.file?.size;
      if (!size && Platform.OS !== 'web') {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (info.exists) size = info.size;
      }
      if (!size || size > 4_000_000) throw new Error('Choose a video under 4 MB.');
      const mime = asset.mimeType || (asset.uri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : asset.uri.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4');
      if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(mime)) throw new Error('Choose an MP4, MOV or WebM video.');
      const base64 = Platform.OS === 'web'
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = () => reject(new Error('Could not read video'));
            if (asset.file) reader.readAsDataURL(asset.file); else reject(new Error('Could not read video'));
          })
        : await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
      setSending(true);
      const message = await api.sendVideo(conversationId, `data:${mime};base64,${base64}`, oneView);
      setMessages(current => current.some(item => item.id === message.id) ? current : [...current, toLocalMessage(message)]);
      setOneView(false);
    } catch (error) { Alert.alert('Video not sent', error instanceof Error ? error.message : 'Please try again.'); }
    finally { setSending(false); }
  };

  const openVideo = async (message: Message) => {
    if (message.oneView) { openOneView(message); return; }
    try {
      const { video } = await api.getVideo(conversationId, message.id);
      if (AppState.currentState === 'active') setOneViewContent({ text: '', image: null, video });
    } catch (error) { Alert.alert('Video unavailable', error instanceof Error ? error.message : 'Please try again.'); }
  };

  const sendPendingPhoto = async (sendOnce: boolean) => {
    if (!pendingPhoto || sending) return;
    const photo = pendingPhoto;
    setPendingPhoto(null);
    setSending(true);
    try {
      const message = await api.sendImage(conversationId, `data:image/jpeg;base64,${photo.base64}`, sendOnce);
      setMessages((current) => (current.some((item) => item.id === message.id) ? current : [...current, toLocalMessage(message)]));
      setOneView(false);
    } catch (error) {
      Alert.alert('Photo not sent', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSending(false);
    }
  };

  const closeSheet = () => setSheet(null);
  const closeCall = useCallback(() => {
    setCallRequest(null);
    onIncomingCallHandled?.();
  }, [onIncomingCallHandled]);

  const requestCall = (callMode: CallMode) => {
    if (callMode === 'Voice' && !audioUnlocked) {
      Alert.alert(
        'Audio Call Unlocks After 1 Minute',
        `Free accounts unlock Audio Call after 1 minute of chatting (${formatTimer(audioRemaining)} left). Upgrade to Bloom Premium to call immediately without waiting!`,
        [
          { text: 'Keep Chatting', style: 'cancel' },
          { text: 'Get Premium', onPress: () => onPremium?.() },
        ]
      );
      return;
    }
    if (callMode === 'Video' && !videoUnlocked) {
      Alert.alert(
        'Video Call Unlocks After 2 Minutes',
        `Free accounts unlock Video Call after 2 minutes of chatting (${formatTimer(videoRemaining)} left). Upgrade to Bloom Premium to call immediately without waiting!`,
        [
          { text: 'Keep Chatting', style: 'cancel' },
          { text: 'Get Premium', onPress: () => onPremium?.() },
        ]
      );
      return;
    }
    setCallRequest({ id: Date.now(), mode: callMode });
  };

  const showCallOptions = () => {
    Alert.alert('Choose a call type', 'How would you like to call?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Voice call', onPress: () => requestCall('Voice') },
      { text: 'Video call', onPress: () => requestCall('Video') },
    ]);
  };

  const confirmBlockPartner = () => {
    Alert.alert(
      `Block ${partner.name}?`,
      'They will no longer be able to chat, mail, or match with you. You can unblock them anytime in Blocked Users.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: () => { void onBlock?.(); } },
      ]
    );
  };

  const shareItem = (label: string, type: ChatMessage['type'] = 'text') => {
    closeSheet();
    void api.sendMessage(conversationId, type, label).then((message) =>
      setMessages((current) => (current.some((item) => item.id === message.id) ? current : [...current, toLocalMessage(message)]))
    );
  };

  const currentCountry = partner.country?.trim() || partner.originCountry || 'Private';
  const partnerFlag = flagForCountry(currentCountry, partner.countryCode || partner.originCountryCode);

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 7 }]}>
      <View style={styles.headerLeft}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onBack ?? onEnd}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setProfileOpen(true)} style={styles.person}>
          <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.avatar} />
          <View style={styles.personMeta}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>{partner.name}, {partner.age}</Text>
              {partner.verified && <Ionicons name="checkmark-circle" size={14} color="#73DDBB" />}
            </View>
            <Text style={styles.status} numberOfLines={1}>
              {`${partner.online ? 'Online · ' : ''}${partnerFlag} ${currentCountry}`}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
      <View style={styles.headerActions}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Choose voice or video call"
          onPress={showCallOptions}
          style={[styles.headerButton, !audioUnlocked && !videoUnlocked && styles.headerButtonLocked]}
        >
          <Ionicons name="call-outline" size={17} color={audioUnlocked || videoUnlocked ? '#FFFFFF' : 'rgba(255,255,255,0.45)'} />
          {!audioUnlocked && !videoUnlocked && (
            <View style={styles.lockBadge}>
              <Ionicons name="lock-closed" size={8} color="#FFFFFF" />
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Report ${partner.name}`}
          onPress={() => setReportOpen(true)}
          style={styles.headerButton}
        >
          <Ionicons name="flag-outline" size={17} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Block ${partner.name}`}
          onPress={confirmBlockPartner}
          style={styles.headerButton}
        >
          <Ionicons name="ban-outline" size={17} color={palette.danger} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onEnd} style={styles.endMini}>
          <Ionicons name="call" size={17} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <LinearGradient colors={['#2A0B17', '#64152F']} style={styles.top}>
        {header}
      </LinearGradient>

      {mode === 'Text' ? (
        <>
          {!randomMatch && !searchingNext && !strangerLeft && (
            <View style={styles.matchBanner}>
              <Ionicons name="flower-outline" size={14} color={palette.coral} />
              <Text style={styles.matchText}>Connected for <Text style={{ fontWeight: '900' }}>{topic}</Text></Text>
            </View>
          )}

          {/* Call Unlock Progress Banner (Free accounts only; hidden for active Premium) */}
          {!searchingNext && !strangerLeft && !premium && (!audioUnlocked || !videoUnlocked) && (
            <TouchableOpacity activeOpacity={0.85} onPress={onPremium} style={styles.callTimerBar}>
              <Ionicons name="time-outline" size={14} color={palette.violet} />
              <Text style={styles.callTimerText}>
                {!audioUnlocked
                  ? `Audio in ${formatTimer(audioRemaining)} · Video in ${formatTimer(videoRemaining)} · Instant with PRO`
                  : `Audio unlocked! Video in ${formatTimer(videoRemaining)} · Instant with PRO`}
              </Text>
            </TouchableOpacity>
          )}


          {searchingNext ? (
            <View style={[styles.messages, styles.searchingMessages]}>
              <BloomingMatchOverlay
                visible
                mode={matchingMode}
                preference={matchPreference}
                onFindMatch={onFindNextMatch}
                onCancel={onCancelNextSearch}
                onMatch={onNextMatchFound}
              />
            </View>
          ) : strangerLeft ? (
            <View style={[styles.messages, styles.leftNoticeWrap]}>
              <View style={styles.leftNotice}>
                <Ionicons name="person-remove-outline" size={27} color={palette.coral} />
                <Text style={styles.leftNoticeTitle}>The stranger has left the chat</Text>
                <TouchableOpacity onPress={onStartChat} style={styles.startChatButton}>
                  <Text style={styles.startChatText}>Start the chat</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.messages}>
            <ScrollView
              ref={scrollRef}
              style={styles.messages}
              contentContainerStyle={styles.messagesContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onScrollBeginDrag={() => { followLatest.current = false; }}
              onScroll={({ nativeEvent: { contentOffset, layoutMeasurement, contentSize } }) => {
                const atBottom = isChatAtBottom(contentOffset.y, layoutMeasurement.height, contentSize.height);
                followLatest.current = atBottom;
                setShowScrollDown(!atBottom);
              }}
              scrollEventThrottle={16}
              onLayout={() => { if (followLatest.current) scrollRef.current?.scrollToEnd({ animated: false }); }}
              onContentSizeChange={() => {
                if (followLatest.current) scrollRef.current?.scrollToEnd({ animated: false });
                else setShowScrollDown(true);
              }}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.today}>TODAY</Text>
              {messages.map((message) => (
              <TouchableOpacity
                disabled={message.oneView ? message.mine || Boolean(message.viewedAt) : message.type !== 'video'}
                onPress={() => message.type === 'video' ? void openVideo(message) : openOneView(message)}
                key={message.id}
                style={[styles.messageRow, message.mine ? styles.mineRow : styles.theirRow]}
              >
                {!message.mine && <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.tinyAvatar} />}
                {message.mine ? (
                  <LinearGradient colors={['#B64664', '#7D1534']} style={[styles.bubble, styles.mineBubble]}>
                    {message.type === 'image' && !message.oneView && <PhotoPreview conversationId={conversationId} messageId={message.id} />}
                    {(message.oneView || message.type !== 'image') && <Text style={styles.mineText}>
                      {message.oneView ? oneViewLabel(message.type, Boolean(message.viewedAt)) : message.type === 'video' ? 'Play' : message.text}
                    </Text>}
                    <View style={styles.meta}>
                      <Text style={styles.mineTime}>{message.time}</Text>
                      <Ionicons name="checkmark-done" size={13} color="rgba(255,255,255,0.75)" />
                    </View>
                  </LinearGradient>
                ) : (
                  <View style={[styles.bubble, styles.theirBubble]}>
                    {message.type === 'image' && !message.oneView && <PhotoPreview conversationId={conversationId} messageId={message.id} />}
                    {(message.oneView || message.type !== 'image') && <Text style={styles.theirText}>
                      {message.oneView ? oneViewLabel(message.type, Boolean(message.viewedAt)) : message.type === 'video' ? 'Play' : message.text}
                    </Text>}
                    <Text style={styles.theirTime}>{message.time}</Text>
                  </View>
                )}
              </TouchableOpacity>
              ))}

              {partnerTyping && (
              <View style={[styles.messageRow, styles.theirRow]}>
                <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.tinyAvatar} />
                <View style={styles.typing}>
                  <Text style={styles.typingText}>{partner.name} is typing…</Text>
                </View>
              </View>
              )}
            </ScrollView>
            {showScrollDown && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Scroll to latest messages" onPress={jumpToLatest} style={styles.scrollDown}>
              <Ionicons name="arrow-down" size={23} color={palette.coral} />
            </TouchableOpacity>}
            </View>
          )}

          <View style={styles.nextBar}>
            <TouchableOpacity disabled={searchingNext} onPress={onNext} style={[styles.nextButton, searchingNext && { opacity: 0.5 }]}>
              <Ionicons name="shuffle" size={16} color={palette.coral} />
              <Text style={styles.nextText}>Next person</Text>
            </TouchableOpacity>
            <Text style={styles.privateText}>
              <Ionicons name="shield-checkmark" size={10} /> Private &amp; encrypted
            </Text>
          </View>

          <View style={[styles.composer, { paddingBottom: keyboard.visible ? 8 : Math.max(insets.bottom, 9) }]}>
            <TouchableOpacity disabled={searchingNext || strangerLeft} onPress={() => setSheet('media')} style={styles.add}>
              <Ionicons name="add" size={24} color={palette.coral} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open icebreakers"
              disabled={searchingNext || strangerLeft}
              onPress={() => setSheet('icebreaker')}
              style={styles.composerIcon}
            >
              <Ionicons name="bulb-outline" size={20} color={palette.gold} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="switch"
              accessibilityState={{ checked: oneView }}
              accessibilityLabel="One View"
              disabled={searchingNext || strangerLeft}
              onPress={() => setOneView(!oneView)}
              style={{ padding: 5 }}
            >
              <Ionicons name={oneView ? 'eye' : 'eye-outline'} size={21} color={oneView ? palette.coral : palette.inkMuted} />
            </TouchableOpacity>
            <View style={styles.inputWrap}>
              <TextInput
                value={input}
                onChangeText={handleInputChange}
                editable={!searchingNext && !strangerLeft}
                placeholder={searchingNext ? 'Searching for your next chat…' : strangerLeft ? 'Chat ended' : oneView ? 'One View message...' : `Message ${partner.name}...`}
                placeholderTextColor={palette.inkMuted}
                style={styles.input}
                onSubmitEditing={send}
                returnKeyType="send"
              />
              <Ionicons name="happy-outline" size={20} color={palette.inkMuted} />
            </View>
            <TouchableOpacity disabled={sending || searchingNext || strangerLeft} onPress={send} style={[styles.send, (sending || searchingNext || strangerLeft) && { opacity: 0.5 }]}>
              <Ionicons name="send" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <>
          <View style={styles.callStage}>
            {mode === 'Video' ? (
              <>
                <PersonAvatar avatar={partner.avatar} gender={partner.gender} blurRadius={revealed ? 0 : 18} style={styles.callImage} />
                <LinearGradient colors={['transparent', 'rgba(17,10,24,0.7)']} style={StyleSheet.absoluteFill} />
                {!revealed && (
                  <View style={styles.blurCard}>
                    <Ionicons name="eye-off" size={26} color="#FFFFFF" />
                    <Text style={styles.blurTitle}>Face blur is on</Text>
                    <Text style={styles.blurText}>A gentle start while safety checks finish.</Text>
                    <TouchableOpacity onPress={() => setRevealed(true)} style={styles.revealButton}>
                      <Text style={styles.revealText}>Show when ready</Text>
                    </TouchableOpacity>
                  </View>
                )}
                <View style={styles.selfPreview}>
                  <PersonAvatar avatar={currentUserAvatar} gender={currentUserGender} style={styles.selfImage} />
                  <Text style={styles.you}>YOU</Text>
                </View>
              </>
            ) : (
              <>
                <View style={styles.voiceRings}>
                  <View style={styles.voiceRingOuter}>
                    <View style={styles.voiceRing}>
                      <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.voiceAvatar} />
                    </View>
                  </View>
                </View>
                <Text style={styles.voiceName}>Talking with {partner.name}</Text>
                <Text style={styles.voiceTime}>{formatTimer(elapsedSeconds)}</Text>
                <View style={styles.voiceTag}>
                  <Ionicons name="sparkles" size={14} color={palette.coral} />
                  <Text style={styles.voiceTagText}>{moodLabel(topic)}</Text>
                </View>
              </>
            )}
            <View style={styles.callTopPill}>
              <View style={styles.secureDot} />
              <Text style={styles.callTopText}>Private call</Text>
            </View>
          </View>
          <View style={[styles.callControls, { paddingBottom: insets.bottom + 14 }]}>
            <TouchableOpacity onPress={() => setSpeakerOn(!speakerOn)} style={[styles.callControl, !speakerOn && styles.offControl]}>
              <Ionicons name={speakerOn ? 'volume-high' : 'volume-medium-outline'} size={22} color="#FFFFFF" />
              <Text style={styles.callControlText}>{speakerOn ? 'Speaker' : 'Earpiece'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMicOn(!micOn)} style={[styles.callControl, !micOn && styles.offControl]}>
              <Ionicons name={micOn ? 'mic' : 'mic-off'} size={22} color="#FFFFFF" />
              <Text style={styles.callControlText}>Mute</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onEnd} style={styles.endCall}>
              <Ionicons name="call" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            {mode === 'Video' && (
              <TouchableOpacity onPress={() => setCameraOn(!cameraOn)} style={[styles.callControl, !cameraOn && styles.offControl]}>
                <Ionicons name={cameraOn ? 'videocam' : 'videocam-off'} size={22} color="#FFFFFF" />
                <Text style={styles.callControlText}>Camera</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onNext} style={styles.callControl}>
              <Ionicons name="shuffle" size={22} color="#FFFFFF" />
              <Text style={styles.callControlText}>Next</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      <Modal visible={sheet === 'media'} transparent animationType="slide" onRequestClose={closeSheet}>
        <View style={styles.modal}>
          <TouchableOpacity style={{ flex: 1 }} onPress={closeSheet} />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
            <View style={styles.handle} />
            {sheet === 'media' && (
              <>
                <SheetHead title="Share in chat" subtitle={oneView ? 'One View is ON for this photo' : 'Shared privately in this chat'} onClose={closeSheet} />
                <View style={styles.mediaRow}>
                  {[
                    ['camera', 'Camera'],
                    ['image', 'Picture'],
                    ['videocam', 'Video'],
                    ['wallet', 'Send Coins'],
                  ].map(([icon, label]) => (
                    <TouchableOpacity
                      key={label}
                      onPress={() => {
                        if (label === 'Send Coins') {
                          closeSheet();
                          setProfileOpen(true);
                        } else if (label === 'Video') {
                          void shareVideo();
                        } else {
                          void shareImage(label === 'Camera' ? 'camera' : 'library');
                        }
                      }}
                      style={styles.mediaItem}
                    >
                      <View style={styles.mediaIcon}>
                        <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={22} color={label === 'Send Coins' ? palette.gold : palette.violet} />
                      </View>
                      <Text style={styles.mediaText}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={sheet === 'icebreaker'} animationType="slide" onRequestClose={closeSheet}>
        <View style={[styles.icebreakerScreen, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 10 }]}>
          <SheetHead title="Icebreakers" subtitle="Tap a question to send it in the chat" onClose={closeSheet} />
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setIcebreakerOptions((current) => [...current].sort(() => Math.random() - 0.5))}
            style={styles.shuffleAll}
          >
            <Ionicons name="shuffle" size={17} color={palette.violet} />
            <Text style={styles.shuffleBtnText}>Shuffle questions</Text>
          </TouchableOpacity>
          <ScrollView style={styles.icebreakerList} contentContainerStyle={styles.icebreakerListContent}>
            {icebreakerOptions.map((item, index) => (
              <TouchableOpacity
                key={`${item.text}-${index}`}
                accessibilityRole="button"
                onPress={() => shareItem(`${item.emoji} ${item.text}`)}
                style={styles.icebreakerOption}
              >
                <Text style={styles.icebreakerEmoji}>{item.emoji}</Text>
                <Text style={styles.icebreakerOptionText}>{item.text}</Text>
                <Ionicons name="send" size={15} color={palette.violet} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={pendingPhoto !== null} transparent animationType="fade" onRequestClose={() => setPendingPhoto(null)}>
        <View style={styles.photoPreviewShade}>
          <View style={styles.photoPreviewCard}>
            <SheetHead title="Send photo" subtitle="Choose how this photo appears in chat" onClose={() => setPendingPhoto(null)} />
            {pendingPhoto && <Image source={{ uri: pendingPhoto.uri }} resizeMode="contain" style={styles.pendingPhotoPreview} />}
            <View style={styles.photoPreviewActions}>
              <TouchableOpacity disabled={sending} onPress={() => { void sendPendingPhoto(false); }} style={styles.photoDoneButton}>
                <Ionicons name="checkmark" size={18} color="#FFFFFF" />
                <Text style={styles.sheetButtonText}>Done</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={sending} onPress={() => { void sendPendingPhoto(true); }} style={styles.photoOneViewButton}>
                <Ionicons name="eye-outline" size={18} color="#FFFFFF" />
                <Text style={styles.sheetButtonText}>One View</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={oneViewContent !== null} transparent animationType="fade" onRequestClose={() => setOneViewContent(null)}>
        <View style={styles.oneViewShade}>
          <Text style={styles.oneViewTitle}>{oneViewContent?.video ? 'Video' : oneViewContent?.image ? 'Photo' : 'Message'}</Text>
          {oneViewContent?.video ? <ChatVideo source={oneViewContent.video} /> : oneViewContent?.image ? (
            <Image source={{ uri: oneViewContent.image }} resizeMode="contain" style={styles.oneViewImage} />
          ) : (
            <Text style={styles.oneViewText}>{oneViewContent?.text}</Text>
          )}
          <TouchableOpacity accessibilityRole="button" onPress={() => setOneViewContent(null)} style={styles.oneViewClose}>
            <Text style={styles.oneViewCloseText}>{oneViewContent?.once ? 'Close and delete' : 'Close'}</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      <UserProfileModal
        partner={partner}
        visible={profileOpen}
        premium={premium}
        conversationId={conversationId}
        isFriend={isFriend}
        friendPending={friendPending}
        audioUnlocked={audioUnlocked}
        videoUnlocked={videoUnlocked}
        onClose={() => setProfileOpen(false)}
        onAddFriend={() => onAddFriend?.()}
        onStartCall={(callMode) => {
          setProfileOpen(false);
          requestCall(callMode);
        }}
        onBlock={onBlock}
        onUpgradePremium={onPremium}
        onCoinsSent={onCoinsSent}
      />

      <CallOverlay
        conversationStartedAtMs={startedAtMs}
        premium={premium}
        directCallUnlocked={directCallUnlocked}
        conversationId={conversationId}
        currentUserId={currentUserId}
        currentUserAvatar={currentUserAvatar}
        currentUserGender={currentUserGender}
        partner={partner}
        request={callRequest}
        incoming={incomingCall ?? null}
        onClose={closeCall}
        onReport={() => setReportOpen(true)}
        onBlock={confirmBlockPartner}
      />
      <ReportModal
        visible={reportOpen}
        reportedId={partner.id}
        reportedName={partner.name}
        conversationId={conversationId}
        onClose={() => setReportOpen(false)}
        onSubmitted={(alsoBlocked) => {
          if (alsoBlocked) void onBlock?.();
        }}
      />
    </View>
  );
}

function PhotoPreview({ conversationId, messageId }: { conversationId: string; messageId: string }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void api.getImage(conversationId, messageId).then((uri) => { if (active) setImage(uri); }).catch(() => {});
    return () => { active = false; };
  }, [conversationId, messageId]);
  return image ? (
    <Image source={{ uri: image }} style={{ width: 190, height: 190, borderRadius: 12, marginBottom: 5 }} resizeMode="cover" />
  ) : (
    <View style={{ width: 190, height: 100, justifyContent: 'center', alignItems: 'center' }}>
      <Ionicons name="image-outline" size={24} color={palette.inkMuted} />
    </View>
  );
}

function moodLabel(topic: string) { return topic === 'Open to anything' ? 'Just chatting' : topic; }
function SheetHead({ title, subtitle, onClose }: { title: string; subtitle: string; onClose: () => void }) {
  return (
    <View style={styles.sheetHead}>
      <View>
        <Text style={styles.sheetTitle}>{title}</Text>
        <Text style={styles.sheetSub}>{subtitle}</Text>
      </View>
      <TouchableOpacity onPress={onClose}>
        <Ionicons name="close-circle" size={28} color={palette.inkMuted} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  oneViewShade: { flex: 1, backgroundColor: '#160D17', alignItems: 'center', justifyContent: 'center', padding: 24 },
  oneViewTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', marginBottom: 18 },
  oneViewImage: { width: '100%', height: '70%' },
  oneViewText: { color: '#FFFFFF', fontSize: 19, textAlign: 'center' },
  oneViewClose: { backgroundColor: palette.coral, paddingHorizontal: 20, paddingVertical: 13, borderRadius: 18, marginTop: 22 },
  oneViewCloseText: { color: '#FFFFFF', fontWeight: '800' },
  screen: { flex: 1, backgroundColor: palette.canvas },
  searchingMessages: { position: 'relative', overflow: 'hidden', backgroundColor: palette.canvas },
  leftNoticeWrap: { alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: palette.canvas },
  leftNotice: { width: '100%', maxWidth: 330, alignItems: 'center', gap: 14, padding: 16 },
  leftNoticeTitle: { color: palette.ink, fontSize: 16, fontWeight: '900', textAlign: 'center' },
  startChatButton: { minHeight: 42, paddingHorizontal: 24, borderRadius: 22, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  startChatText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  top: { backgroundColor: palette.night },
  header: { minHeight: 74, paddingHorizontal: 10, paddingBottom: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  headerLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  backButton: { width: 33, height: 33, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  person: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  personMeta: { flex: 1, minWidth: 0 },
  avatar: { width: 38, height: 38, borderRadius: 14, borderWidth: 2, borderColor: '#FFFFFF' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900', flexShrink: 1 },
  status: { color: 'rgba(255,255,255,0.68)', fontSize: 9.5, marginTop: 2 },
  headerActions: { flexDirection: 'row', gap: 5 },
  headerButton: { width: 33, height: 33, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  headerButtonLocked: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  lockBadge: { position: 'absolute', right: -1, bottom: -1, width: 14, height: 14, borderRadius: 7, backgroundColor: '#6D2943', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#2A0B17' },
  endMini: { width: 33, height: 33, borderRadius: 17, backgroundColor: palette.danger, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '135deg' }] },
  matchBanner: { minHeight: 35, backgroundColor: palette.coralSoft, borderBottomWidth: 1, borderBottomColor: '#FFD1DA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
  matchText: { color: '#8D5963', fontSize: 10 },
  callTimerBar: { minHeight: 30, backgroundColor: palette.violetSoft, borderBottomWidth: 1, borderBottomColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
  callTimerText: { color: palette.violet, fontSize: 9.5, fontWeight: '900' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  actionLabel: { color: palette.inkSoft, fontSize: 8.5, fontWeight: '800' },
  messages: { flex: 1 },
  scrollDown: { position: 'absolute', right: 18, bottom: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.coral, elevation: 5 },
  messagesContent: { paddingHorizontal: 14, paddingVertical: 15 },
  today: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 1, alignSelf: 'center', marginBottom: 11 },
  messageRow: { maxWidth: '87%', marginVertical: 5, flexDirection: 'row', alignItems: 'flex-end', gap: 5 },
  mineRow: { alignSelf: 'flex-end' },
  theirRow: { alignSelf: 'flex-start' },
  tinyAvatar: { width: 25, height: 25, borderRadius: 9 },
  bubble: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18 },
  mineBubble: { borderBottomRightRadius: 5 },
  theirBubble: { borderBottomLeftRadius: 5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  mineText: { color: '#FFFFFF', fontSize: 13.5, lineHeight: 19 },
  theirText: { color: palette.ink, fontSize: 13.5, lineHeight: 19 },
  meta: { flexDirection: 'row', justifyContent: 'flex-end', gap: 3, alignItems: 'center', marginTop: 3 },
  mineTime: { color: 'rgba(255,255,255,0.7)', fontSize: 8.5 },
  theirTime: { color: palette.inkMuted, fontSize: 8.5, marginTop: 4 },
  typing: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderBottomLeftRadius: 5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  typingText: { color: palette.inkMuted, fontSize: 10.5, fontStyle: 'italic' },
  nextBar: { minHeight: 38, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 13 },
  nextButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 15, backgroundColor: palette.coralSoft },
  nextText: { color: palette.coral, fontSize: 10, fontWeight: '900' },
  privateText: { color: palette.inkMuted, fontSize: 8.5 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, paddingTop: 8, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: palette.line },
  add: { width: 39, height: 39, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.coralSoft },
  composerIcon: { width: 28, height: 36, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flex: 1, height: 42, borderRadius: 21, backgroundColor: palette.surfaceAlt, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13 },
  input: { flex: 1, height: '100%', color: palette.ink, fontSize: 12.5 },
  send: { width: 42, height: 42, borderRadius: 21, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  callStage: { flex: 1, backgroundColor: palette.night, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  callImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  callTopPill: { position: 'absolute', top: 13, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(22,13,30,0.62)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  secureDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#4BE0AD' },
  callTopText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '700' },
  selfPreview: { position: 'absolute', right: 13, bottom: 15, width: 91, height: 124, borderRadius: 18, overflow: 'hidden', borderWidth: 2, borderColor: '#FFFFFF' },
  selfImage: { width: '100%', height: '100%' },
  you: { position: 'absolute', bottom: 5, left: 6, color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  blurCard: { position: 'absolute', alignItems: 'center', backgroundColor: 'rgba(23,14,31,0.72)', padding: 19, borderRadius: 22, width: 240 },
  blurTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '900', marginTop: 8 },
  blurText: { color: '#CFC3D5', fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 4 },
  revealButton: { backgroundColor: '#FFFFFF', paddingHorizontal: 15, paddingVertical: 9, borderRadius: 16, marginTop: 12 },
  revealText: { color: palette.ink, fontSize: 10, fontWeight: '900' },
  voiceRings: { alignItems: 'center', justifyContent: 'center' },
  voiceRingOuter: { width: 220, height: 220, borderRadius: 110, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,77,109,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  voiceRing: { width: 164, height: 164, borderRadius: 82, padding: 8, backgroundColor: 'rgba(255,77,109,0.2)' },
  voiceAvatar: { width: '100%', height: '100%', borderRadius: 76 },
  voiceName: { color: '#FFFFFF', fontSize: 19, fontWeight: '900', marginTop: 22 },
  voiceTime: { color: '#BFB1C7', fontSize: 12, marginTop: 5 },
  voiceTag: { flexDirection: 'row', gap: 5, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, marginTop: 13 },
  voiceTagText: { color: '#E7DEE9', fontSize: 9.5, fontWeight: '700' },
  callControls: { backgroundColor: '#171020', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingTop: 13 },
  callControl: { alignItems: 'center', gap: 4 },
  offControl: { opacity: 0.55 },
  callControlText: { color: '#BFB4C5', fontSize: 8.5, fontWeight: '700' },
  endCall: { width: 58, height: 58, borderRadius: 29, backgroundColor: palette.danger, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '135deg' }], ...shadow.coral },
  modal: { flex: 1, backgroundColor: 'rgba(17,10,22,0.5)' },
  sheet: { backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 9 },
  handle: { width: 37, height: 4, borderRadius: 2, backgroundColor: '#D8CFDA', alignSelf: 'center', marginBottom: 14 },
  icebreakerScreen: { flex: 1, backgroundColor: palette.canvas, paddingHorizontal: 18 },
  shuffleAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, alignSelf: 'flex-start', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18, backgroundColor: palette.violetSoft, marginBottom: 12 },
  icebreakerList: { flex: 1 },
  icebreakerListContent: { gap: 9, paddingBottom: 18 },
  icebreakerOption: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  icebreakerEmoji: { fontSize: 22 },
  icebreakerOptionText: { flex: 1, color: palette.ink, fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
  photoPreviewShade: { flex: 1, backgroundColor: 'rgba(17,10,22,0.82)', justifyContent: 'center', padding: 20 },
  photoPreviewCard: { backgroundColor: palette.canvas, borderRadius: 24, padding: 16 },
  pendingPhotoPreview: { width: '100%', height: 330, marginBottom: 14, borderRadius: 16, backgroundColor: '#170D19' },
  photoPreviewActions: { flexDirection: 'row', gap: 10 },
  photoDoneButton: { flex: 1, height: 48, borderRadius: 24, backgroundColor: palette.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  photoOneViewButton: { flex: 1, height: 48, borderRadius: 24, backgroundColor: palette.violet, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 15 },
  sheetTitle: { color: palette.ink, fontSize: 19, fontWeight: '900' },
  sheetSub: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
  shuffleBtnText: { color: palette.violet, fontSize: 11, fontWeight: '900' },
  sheetButtonText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  mediaRow: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 8 },
  mediaItem: { alignItems: 'center' },
  mediaIcon: { width: 52, height: 52, borderRadius: 17, backgroundColor: palette.violetSoft, alignItems: 'center', justifyContent: 'center' },
  mediaText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '800', marginTop: 6 },
});
