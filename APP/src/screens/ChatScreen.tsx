import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Keyboard, Modal, StyleSheet } from 'react-native';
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
import EmojiGifTray, { GifChoice } from '../components/EmojiGifTray';
import { useScreenProtection } from '../lib/screenProtection';
import { useKeyboard } from '../lib/useKeyboard';
import { flagForCountry } from '../lib/location';
import type { CallMode, CallRequest, IncomingCall } from '../components/CallOverlay.types';

const AUDIO_CALL_UNLOCK_SECONDS = 60; // 1 minute
const VIDEO_CALL_UNLOCK_SECONDS = 120; // 2 minutes

const ICEBREAKERS = [
  { emoji: '🌍', text: 'If you could teleport anywhere this weekend, where would you go?' },
  { emoji: '🍕', text: 'Pizza or biryani for the rest of your life?' },
  { emoji: '🎵', text: 'What song is stuck in your head right now?' },
  { emoji: '🎬', text: 'What movie or show could you rewatch ten times?' },
  { emoji: '☕', text: 'Late-night deep talks or early-morning coffee walks?' },
];

interface Message { id: string; mine: boolean; text: string; time: string; type: ChatMessage['type']; oneView: boolean; viewedAt: string | null; gifUrl?: string | null; }
interface Props {
  partner: Partner;
  conversationId: string;
  conversationCreatedAt?: string;
  currentUserId: string;
  currentUserAvatar?: string;
  currentUserGender: Gender;
  mode: ChatMode;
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
}: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  // Dedicated screenshot protection for chats, One View messages, and shared images
  useScreenProtection(`chat-${conversationId}`, true);

  const scrollRef = useRef<import('react-native').ScrollView>(null);
  useEffect(() => {
    if (!keyboard.visible) return;
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(t);
  }, [keyboard.visible]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [friend, setFriend] = useState(isFriend);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [emojiTrayOpen, setEmojiTrayOpen] = useState(false);
  const [icebreakerIdx, setIcebreakerIdx] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(mode === 'Video');
  const [revealed, setRevealed] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [callRequest, setCallRequest] = useState<CallRequest | null>(null);
  const [oneView, setOneView] = useState(false);
  const [oneViewContent, setOneViewContent] = useState<{ text: string; image: string | null } | null>(null);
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

  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const audioPaid = directCallUnlocked === 'Voice' || directCallUnlocked === 'Video';
  const videoPaid = directCallUnlocked === 'Video';
  const audioRemaining = premium || audioPaid ? 0 : Math.max(0, AUDIO_CALL_UNLOCK_SECONDS - elapsedSeconds);
  const videoRemaining = premium || videoPaid ? 0 : Math.max(0, VIDEO_CALL_UNLOCK_SECONDS - elapsedSeconds);
  const audioUnlocked = premium || audioPaid || audioRemaining === 0;
  const videoUnlocked = premium || videoPaid || videoRemaining === 0;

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
    (message: ChatMessage): Message => {
      const meta = (message.metadata ?? {}) as Record<string, unknown>;
      return {
        id: message.id,
        mine: message.senderId === currentUserId,
        text: message.text,
        type: message.type,
        oneView: Boolean(message.oneView),
        viewedAt: message.viewedAt ?? null,
        gifUrl: meta.kind === 'gif' && typeof meta.gifUrl === 'string' ? meta.gifUrl : null,
        time: new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
    },
    [currentUserId]
  );

  useEffect(() => {
    let active = true;
    void api.getConversationDetails(conversationId).then((details) => {
      if (!active) return;
      setMessages(details.messages.map(toLocalMessage));
      if (details.conversationCreatedAt) {
        const parsed = Date.parse(details.conversationCreatedAt);
        if (!Number.isNaN(parsed)) setStartedAtMs(parsed);
      }
    }).catch(() => { });

    const disconnect = api.connectRealtime((event) => {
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
      if (event.type === 'call.locked' && event.conversationId === conversationId) {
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
        if (error instanceof api.ApiError && error.status === 403) {
          Alert.alert('Chat Unavailable', 'Either the user has blocked you.');
        } else if (error instanceof api.ApiError && error.status === 404) {
          Alert.alert('Chat Ended', 'The chat has been ended. User has left the chat.');
        } else {
          Alert.alert('Message not sent', error instanceof Error ? error.message : 'Please try again.');
        }
      })
      .finally(() => setSending(false));
  };

  const sendGif = (gif: GifChoice) => {
    setEmojiTrayOpen(false);
    void api.sendMessage(conversationId, 'text', gif.label, { kind: 'gif', gifUrl: gif.url, title: gif.label })
      .then((message) => {
        setMessages((current) => (current.some((item) => item.id === message.id) ? current : [...current, toLocalMessage(message)]));
      })
      .catch((error) => {
        if (error instanceof api.ApiError && error.status === 403) {
          Alert.alert('Chat Unavailable', 'Either the user has blocked you.');
        } else if (error instanceof api.ApiError && error.status === 404) {
          Alert.alert('Chat Ended', 'The chat has been ended. User has left the chat.');
        } else {
          Alert.alert('GIF not sent', error instanceof Error ? error.message : 'Please try again.');
        }
      });
  };

  const openOneView = (message: Message) => {
    if (message.mine || !message.oneView || message.viewedAt || openingOneView.current) return;
    openingOneView.current = true;
    void api.viewOneViewMessage(conversationId, message.id)
      .then((payload) => {
        setMessages((current) =>
          current.map((item) => (item.id === message.id ? { ...item, viewedAt: new Date().toISOString() } : item))
        );
        if (AppState.currentState === 'active') setOneViewContent({ text: payload.text, image: payload.image });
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
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.65 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.65, allowsEditing: true });
      if (result.canceled || !result.assets[0]?.uri) return;
      const photo = await ImageManipulator.manipulateAsync(
        result.assets[0].uri,
        [{ resize: { width: 1280 } }],
        { format: ImageManipulator.SaveFormat.JPEG, base64: true, compress: 0.65 }
      );
      if (!photo.base64) throw new Error('Photo processing failed');
      const message = await api.sendImage(conversationId, `data:image/jpeg;base64,${photo.base64}`, oneView);
      setMessages((current) => (current.some((item) => item.id === message.id) ? current : [...current, toLocalMessage(message)]));
      setOneView(false);
    } catch (error) {
      Alert.alert('Photo not sent', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const closeSheet = () => setSheet(null);
  const closeCall = useCallback(() => {
    setCallRequest(null);
    onIncomingCallHandled?.();
  }, [onIncomingCallHandled]);

  const addFriend = () => {
    if (friend || friendPending || isFriend) return;
    setFriend(true);
    void onAddFriend?.();
  };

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

  const shareItem = (label: string, type: ChatMessage['type'] = 'text') => {
    closeSheet();
    void api.sendMessage(conversationId, type, label)
      .then((message) =>
        setMessages((current) => (current.some((item) => item.id === message.id) ? current : [...current, toLocalMessage(message)]))
      )
      .catch((error) => {
        if (error instanceof api.ApiError && error.status === 403) {
          Alert.alert('Chat Unavailable', 'Either the user has blocked you.');
        } else if (error instanceof api.ApiError && error.status === 404) {
          Alert.alert('Chat Ended', 'The chat has been ended. User has left the chat.');
        }
      });
  };

  const currentIcebreaker = ICEBREAKERS[icebreakerIdx % ICEBREAKERS.length];
  const partnerFlag = partner.originFlag || partner.flag || flagForCountry(partner.originCountry || partner.country, partner.originCountryCode || partner.countryCode);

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
              {`${partner.online ? 'Online · ' : ''}${partnerFlag} ${partner.originCountry || partner.country}`}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
      <View style={styles.headerActions}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={audioUnlocked ? 'Start a voice call' : `Voice call unlocks in ${formatTimer(audioRemaining)}`}
          accessibilityState={{ disabled: !audioUnlocked }}
          onPress={() => requestCall('Voice')}
          style={[styles.headerButton, !audioUnlocked && styles.headerButtonLocked]}
        >
          <Ionicons name={audioUnlocked ? 'call-outline' : 'call-outline'} size={17} color={audioUnlocked ? '#FFFFFF' : 'rgba(255,255,255,0.45)'} />
          {!audioUnlocked && (
            <View style={styles.lockBadge}>
              <Ionicons name="lock-closed" size={8} color="#FFFFFF" />
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={videoUnlocked ? 'Start a video call' : `Video call unlocks in ${formatTimer(videoRemaining)}`}
          accessibilityState={{ disabled: !videoUnlocked }}
          onPress={() => requestCall('Video')}
          style={[styles.headerButton, !videoUnlocked && styles.headerButtonLocked]}
        >
          <Ionicons name="videocam-outline" size={17} color={videoUnlocked ? '#FFFFFF' : 'rgba(255,255,255,0.45)'} />
          {!videoUnlocked && (
            <View style={styles.lockBadge}>
              <Ionicons name="lock-closed" size={8} color="#FFFFFF" />
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setReportOpen(true)} style={styles.headerButton}>
          <Ionicons name="shield-outline" size={17} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity onPress={onEnd} style={styles.endMini}>
          <Ionicons name="call" size={17} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );

  const actionStrip = (
    <View style={styles.actionStrip}>
      <TouchableOpacity onPress={addFriend} style={styles.action}>
        <Ionicons
          name={friend || friendPending || isFriend ? 'checkmark-circle' : 'person-add'}
          size={18}
          color={friend || friendPending || isFriend ? palette.mint : palette.coral}
        />
        <Text style={styles.actionLabel}>{isFriend ? 'Friend' : friend || friendPending ? 'Pending' : 'Add'}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setProfileOpen(true)} style={styles.action}>
        <Ionicons name="mail-outline" size={18} color={palette.violet} />
        <Text style={styles.actionLabel}>Profile / Mail</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setSheet('icebreaker')} style={styles.action}>
        <Ionicons name="sparkles" size={18} color={palette.gold} />
        <Text style={styles.actionLabel}>Prompt</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setReportOpen(true)} style={styles.action}>
        <Ionicons name="flag-outline" size={18} color={palette.danger} />
        <Text style={styles.actionLabel}>Report</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.screen}>
      <LinearGradient colors={['#2A0B17', '#64152F']} style={styles.top}>
        {header}
      </LinearGradient>

      {mode === 'Text' ? (
        <>
          <View style={styles.matchBanner}>
            <Ionicons name="flower-outline" size={14} color={palette.coral} />
            <Text style={styles.matchText}>
              Connected for <Text style={{ fontWeight: '900' }}>{topic}</Text>
            </Text>
          </View>

          {/* Call Unlock Progress Banner (Free accounts only; hidden for active Premium) */}
          {!premium && (!audioUnlocked || !videoUnlocked) && (
            <TouchableOpacity activeOpacity={0.85} onPress={onPremium} style={styles.callTimerBar}>
              <Ionicons name="time-outline" size={14} color={palette.violet} />
              <Text style={styles.callTimerText}>
                {!audioUnlocked
                  ? `Audio in ${formatTimer(audioRemaining)} · Video in ${formatTimer(videoRemaining)} · Instant with PRO`
                  : `Audio unlocked! Video in ${formatTimer(videoRemaining)} · Instant with PRO`}
              </Text>
            </TouchableOpacity>
          )}

          {actionStrip}

          <ScrollView
            ref={scrollRef}
            style={styles.messages}
            contentContainerStyle={styles.messagesContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.today}>TODAY</Text>
            <View style={styles.questionCard}>
              <View style={styles.questionIcon}><Text>{currentIcebreaker.emoji}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.questionLabel}>ICEBREAKER</Text>
                <Text style={styles.question}>{currentIcebreaker.text}</Text>
              </View>
              <TouchableOpacity onPress={() => setIcebreakerIdx((i) => i + 1)}>
                <Ionicons name="refresh" size={18} color={palette.violet} />
              </TouchableOpacity>
            </View>

            {messages.map((message) => (
              <TouchableOpacity
                disabled={!message.oneView || message.mine || Boolean(message.viewedAt)}
                onPress={() => openOneView(message)}
                key={message.id}
                style={[styles.messageRow, message.mine ? styles.mineRow : styles.theirRow]}
              >
                {!message.mine && <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.tinyAvatar} />}
                {message.mine ? (
                  <LinearGradient colors={['#B64664', '#7D1534']} style={[styles.bubble, styles.mineBubble]}>
                    {message.type === 'image' && !message.oneView && <PhotoPreview conversationId={conversationId} messageId={message.id} />}
                    {message.gifUrl ? (
                      <Image source={{ uri: message.gifUrl }} style={styles.gifBubble} resizeMode="cover" />
                    ) : (
                      (message.oneView || message.type !== 'image') && <Text style={styles.mineText}>
                        {message.oneView ? (message.viewedAt ? 'One View opened' : 'One View photo sent') : message.text}
                      </Text>
                    )}
                    <View style={styles.meta}>
                      <Text style={styles.mineTime}>{message.time}</Text>
                      <Ionicons name="checkmark-done" size={13} color="rgba(255,255,255,0.75)" />
                    </View>
                  </LinearGradient>
                ) : (
                  <View style={[styles.bubble, styles.theirBubble]}>
                    {message.type === 'image' && !message.oneView && <PhotoPreview conversationId={conversationId} messageId={message.id} />}
                    {message.gifUrl ? (
                      <Image source={{ uri: message.gifUrl }} style={styles.gifBubble} resizeMode="cover" />
                    ) : (
                      (message.oneView || message.type !== 'image') && <Text style={styles.theirText}>
                        {message.oneView ? (message.viewedAt ? 'One View opened' : 'Tap to view once') : message.text}
                      </Text>
                    )}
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

          <View style={styles.nextBar}>
            <TouchableOpacity onPress={onNext} style={styles.nextButton}>
              <Ionicons name="shuffle" size={16} color={palette.coral} />
              <Text style={styles.nextText}>Next person</Text>
            </TouchableOpacity>
            <Text style={styles.privateText}>
              <Ionicons name="shield-checkmark" size={10} /> Private &amp; encrypted
            </Text>
          </View>

          <View style={[styles.composer, { paddingBottom: keyboard.visible || emojiTrayOpen ? 8 : Math.max(insets.bottom, 9) }]}>
            <TouchableOpacity onPress={() => { setEmojiTrayOpen(false); setSheet('media'); }} style={styles.add}>
              <Ionicons name="add" size={24} color={palette.coral} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open icebreakers"
              onPress={() => { Keyboard.dismiss(); setEmojiTrayOpen(false); setSheet('icebreaker'); }}
              style={styles.composerIcon}
            >
              <Ionicons name="bulb-outline" size={20} color={palette.gold} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="switch"
              accessibilityState={{ checked: oneView }}
              accessibilityLabel="One View"
              onPress={() => setOneView(!oneView)}
              style={{ padding: 5 }}
            >
              <Ionicons name={oneView ? 'eye' : 'eye-outline'} size={21} color={oneView ? palette.coral : palette.inkMuted} />
            </TouchableOpacity>
            <View style={styles.inputWrap}>
              <TextInput
                value={input}
                onFocus={() => setEmojiTrayOpen(false)}
                onChangeText={handleInputChange}
                placeholder={oneView ? 'One View message...' : `Message ${partner.name}...`}
                placeholderTextColor={palette.inkMuted}
                style={styles.input}
                onSubmitEditing={send}
                returnKeyType="send"
              />
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={emojiTrayOpen ? 'Close emojis and GIFs' : 'Open emojis and GIFs'}
                onPress={() => {
                  if (!emojiTrayOpen) Keyboard.dismiss();
                  setEmojiTrayOpen((prev) => !prev);
                }}
                style={{ paddingLeft: 6, paddingVertical: 4 }}
              >
                <Ionicons name={emojiTrayOpen ? 'keypad-outline' : 'happy-outline'} size={20} color={emojiTrayOpen ? palette.coral : palette.inkMuted} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity disabled={sending} onPress={send} style={[styles.send, sending && { opacity: 0.5 }]}>
              <Ionicons name="send" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {emojiTrayOpen && (
            <View style={{ paddingBottom: Math.max(insets.bottom, 4), backgroundColor: '#FFFFFF' }}>
              <EmojiGifTray
                compact={keyboard.visible}
                onSelectEmoji={(emoji) => {
                  setInput((prev) => `${prev}${emoji}`);
                  api.sendRealtime({ type: 'typing.start', conversationId, targetUserId: partner.id });
                }}
                onBackspace={() => setInput((prev) => Array.from(prev).slice(0, -1).join(''))}
                onSelectGif={sendGif}
                onClose={() => setEmojiTrayOpen(false)}
              />
            </View>
          )}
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
          {actionStrip}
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

      <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={closeSheet}>
        <View style={styles.modal}>
          <TouchableOpacity style={{ flex: 1 }} onPress={closeSheet} />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
            <View style={styles.handle} />
            {sheet === 'icebreaker' && (
              <>
                <SheetHead title="Try an icebreaker" subtitle="Send a fun question to spark the chat" onClose={closeSheet} />
                <View style={styles.bigQuestion}>
                  <Text style={styles.bigQuestionEmoji}>{currentIcebreaker.emoji}</Text>
                  <Text style={styles.bigQuestionText}>{currentIcebreaker.text}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 9 }}>
                  <TouchableOpacity
                    onPress={() => setIcebreakerIdx((i) => i + 1)}
                    style={styles.shuffleBtn}
                  >
                    <Ionicons name="refresh" size={18} color={palette.violet} />
                    <Text style={styles.shuffleBtnText}>Another</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => shareItem(`${currentIcebreaker.emoji} ${currentIcebreaker.text}`)}
                  >
                    <LinearGradient colors={['#8E1838', '#5B1028']} style={styles.sheetButton}>
                      <Ionicons name="send" size={17} color="#FFFFFF" />
                      <Text style={styles.sheetButtonText}>Send this question</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              </>
            )}
            {sheet === 'media' && (
              <>
                <SheetHead title="Share in chat" subtitle={oneView ? 'One View is ON for this photo' : 'Shared privately in this chat'} onClose={closeSheet} />
                <View style={styles.mediaRow}>
                  {[
                    ['camera', 'Camera'],
                    ['image', 'Picture'],
                    ['wallet', 'Send Coins'],
                  ].map(([icon, label]) => (
                    <TouchableOpacity
                      key={label}
                      onPress={() => {
                        if (label === 'Send Coins') {
                          closeSheet();
                          setProfileOpen(true);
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

      <Modal visible={oneViewContent !== null} transparent animationType="fade" onRequestClose={() => setOneViewContent(null)}>
        <View style={styles.oneViewShade}>
          <Text style={styles.oneViewTitle}>One View · Protected</Text>
          {oneViewContent?.image ? (
            <Image source={{ uri: oneViewContent.image }} resizeMode="contain" style={styles.oneViewImage} />
          ) : (
            <Text style={styles.oneViewText}>{oneViewContent?.text}</Text>
          )}
          <TouchableOpacity accessibilityRole="button" onPress={() => setOneViewContent(null)} style={styles.oneViewClose}>
            <Text style={styles.oneViewCloseText}>Close and delete</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      <UserProfileModal
        partner={partner}
        visible={profileOpen}
        premium={premium}
        conversationId={conversationId}
        isFriend={isFriend}
        friendPending={friend || friendPending}
        audioUnlocked={audioUnlocked}
        videoUnlocked={videoUnlocked}
        onClose={() => setProfileOpen(false)}
        onAddFriend={addFriend}
        onStartCall={(callMode) => {
          setProfileOpen(false);
          requestCall(callMode);
        }}
        onBlock={onBlock}
        onUpgradePremium={onPremium}
        onCoinsSent={onCoinsSent}
      />

      <ReportModal
        visible={reportOpen}
        reportedId={partner.id}
        reportedName={partner.name}
        conversationId={conversationId}
        onClose={() => setReportOpen(false)}
        onSubmitted={(blocked) => {
          if (blocked) void onBlock?.();
        }}
      />

      <CallOverlay
        conversationId={conversationId}
        currentUserId={currentUserId}
        currentUserAvatar={currentUserAvatar}
        currentUserGender={currentUserGender}
        partner={partner}
        request={callRequest}
        incoming={incomingCall ?? null}
        onClose={closeCall}
      />
    </View>
  );
}

function PhotoPreview({ conversationId, messageId }: { conversationId: string; messageId: string }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void api.getImage(conversationId, messageId).then((uri) => { if (active) setImage(uri); }).catch(() => { });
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
  actionStrip: { minHeight: 54, flexDirection: 'row', backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: palette.line },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  actionLabel: { color: palette.inkSoft, fontSize: 8.5, fontWeight: '800' },
  messages: { flex: 1 },
  messagesContent: { paddingHorizontal: 14, paddingVertical: 15 },
  today: { color: palette.inkMuted, fontSize: 8.5, fontWeight: '900', letterSpacing: 1, alignSelf: 'center', marginBottom: 11 },
  questionCard: { flexDirection: 'row', gap: 9, alignItems: 'center', backgroundColor: palette.violetSoft, borderRadius: 18, padding: 11, marginBottom: 13 },
  questionIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  questionLabel: { color: palette.violet, fontSize: 7.5, fontWeight: '900', letterSpacing: 0.8 },
  question: { color: '#4E4560', fontSize: 10.5, fontWeight: '800', marginTop: 2 },
  messageRow: { maxWidth: '87%', marginVertical: 5, flexDirection: 'row', alignItems: 'flex-end', gap: 5 },
  mineRow: { alignSelf: 'flex-end' },
  theirRow: { alignSelf: 'flex-start' },
  tinyAvatar: { width: 25, height: 25, borderRadius: 9 },
  bubble: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18 },
  mineBubble: { borderBottomRightRadius: 5 },
  theirBubble: { borderBottomLeftRadius: 5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line },
  gifBubble: { width: 196, height: 136, borderRadius: 12, marginBottom: 4 },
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
  composerIcon: { width: 34, height: 39, alignItems: 'center', justifyContent: 'center' },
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
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 15 },
  sheetTitle: { color: palette.ink, fontSize: 19, fontWeight: '900' },
  sheetSub: { color: palette.inkMuted, fontSize: 9.5, marginTop: 2 },
  bigQuestion: { backgroundColor: palette.violetSoft, borderRadius: 20, padding: 17, alignItems: 'center', marginBottom: 13 },
  bigQuestionEmoji: { fontSize: 29 },
  bigQuestionText: { color: '#4E4560', fontSize: 14, fontWeight: '800', textAlign: 'center', lineHeight: 20, marginTop: 8 },
  shuffleBtn: { height: 49, paddingHorizontal: 15, borderRadius: 24, backgroundColor: palette.violetSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  shuffleBtnText: { color: palette.violet, fontSize: 11, fontWeight: '900' },
  sheetButton: { height: 49, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  sheetButtonText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  mediaRow: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 8 },
  mediaItem: { alignItems: 'center' },
  mediaIcon: { width: 52, height: 52, borderRadius: 17, backgroundColor: palette.violetSoft, alignItems: 'center', justifyContent: 'center' },
  mediaText: { color: palette.inkSoft, fontSize: 9.5, fontWeight: '800', marginTop: 6 },
});
