import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SplashScreen } from './src/screens/EntryScreens';
import HomeScreen from './src/screens/HomeScreen';
import RandomMatchScreen from './src/screens/RandomMatchScreen';
import ChatScreen from './src/screens/ChatScreen';
import FriendsScreen from './src/screens/FriendsScreen';
import PeopleScreen from './src/screens/PeopleScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import CreatorScreen, { CreatorSection } from './src/screens/CreatorScreen';
import BlockedUsersScreen from './src/screens/BlockedUsersScreen';
import NearbyScreen from './src/screens/NearbyScreen';
import DatingCardsScreen from './src/screens/DatingCardsScreen';
import MatchHistoryScreen from './src/screens/MatchHistoryScreen';
import MailboxScreen from './src/screens/MailboxScreen';
import FaqScreen from './src/screens/FaqScreen';
import WalletScreen from './src/screens/WalletScreen';
import LikedScreen from './src/screens/LikedScreen';
import ReviewScreen from './src/screens/ReviewScreen';
import ComingSoonScreen from './src/screens/ComingSoonScreen';
import { EndChatScreen, NotificationsScreen } from './src/screens/UtilityScreens';
import LaunchFlow, { LaunchStep } from './src/components/LaunchFlow';
import MatchPreferenceModal, { MatchPreference } from './src/components/MatchPreferenceModal';
import BloomingMatchOverlay from './src/components/BloomingMatchOverlay';
import AgePromptModal from './src/components/AgePromptModal';
import MenuDrawer, { MenuDestination } from './src/components/MenuDrawer';
import BottomNavigation, { BottomTab } from './src/components/BottomNavigation';
import { ConversationSummary, Partner, SessionUser } from './src/types/chat';
import type { ChatMode } from './src/types/chat';
import type { CallMode, IncomingCall } from './src/components/CallOverlay.types';
import {
  clearRegistration,
  loadAgeConfirmed,
  loadCreatorMode,
  loadGenderDoNotAsk,
  loadRegisteredGender,
  RegisteredGender,
  saveAgeConfirmed,
  saveCreatorMode,
  saveGenderDoNotAsk,
  saveRegisteredGender,
} from './src/lib/registration';
import { useScreenProtection } from './src/lib/screenProtection';
import * as api from './src/lib/api';
import { AppearanceProvider } from './src/components/ThemedPrimitives';
import KeyboardSafeView from './src/components/KeyboardSafeView';
import AdBlockWarning from './src/components/AdBlockWarning';
import VpnBlockScreen from './src/components/VpnBlockScreen';
import { showDueAd } from './src/lib/ads';
import { useKeyboard } from './src/lib/useKeyboard';
import { checkVpnActive } from './src/lib/vpnDetector';
import { getLaunchPermissionSnapshot } from './src/lib/permissions';
import { detectCurrentLocation } from './src/lib/location';

type Screen =
  | 'splash'
  | 'home'
  | 'matching'
  | 'chat'
  | 'end'
  | 'friends'
  | 'chats'
  | 'create'
  | 'search'
  | 'suggestions'
  | 'nearby'
  | 'dating'
  | 'history'
  | 'liked'
  | 'review'
  | 'mailbox'
  | 'creator_mailbox'
  | 'blocked'
  | 'faqs'
  | 'wallet'
  | 'settings'
  | 'profile'
  | 'creator'
  | 'notifications';

const NON_HISTORY_SCREENS: Screen[] = ['splash', 'matching', 'chat', 'end'];

function previewParam(name: string) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

function initialScreen(): Screen {
  const preview = previewParam('preview');
  const allowed: Screen[] = [
    'home', 'matching', 'chat', 'end', 'friends', 'chats', 'create', 'search', 'suggestions',
    'nearby', 'dating', 'history', 'liked', 'review', 'mailbox', 'creator_mailbox', 'blocked', 'faqs', 'wallet',
    'settings', 'notifications',
  ];
  return allowed.includes(preview as Screen) ? preview as Screen : 'splash';
}

export default function App() {
  // Global screenshot protection across the app (reinforced on Chat & Dating/Like screens)
  useScreenProtection('bloom-global', true);
  const keyboard = useKeyboard();

  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [launchStep, setLaunchStep] = useState<LaunchStep>(null);
  const [returningGenderCheck, setReturningGenderCheck] = useState(false);
  const [planOrigin, setPlanOrigin] = useState<'launch' | 'upgrade'>('launch');
  const [gender, setGender] = useState<RegisteredGender | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [people, setPeople] = useState<Partner[]>([]);
  const [friends, setFriends] = useState<Partner[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<Partner[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<string[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [unreadGeneralMail, setUnreadGeneralMail] = useState(0);
  const [unreadCreatorMail, setUnreadCreatorMail] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [preference, setPreference] = useState<MatchPreference>('Random');
  const [requestedMode, setRequestedMode] = useState<ChatMode>('Text');
  const [preferenceOpen, setPreferenceOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [creatorMode, setCreatorMode] = useState(false);
  const [creatorSection, setCreatorSection] = useState<CreatorSection>('all');
  const [adWarning, setAdWarning] = useState(false);
  const [adChecking, setAdChecking] = useState(false);
  const [vpnBlocked, setVpnBlocked] = useState(false);
  const [vpnChecking, setVpnChecking] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(true);
  const [agePromptOpen, setAgePromptOpen] = useState(false);
  const [ageSaving, setAgeSaving] = useState(false);
  const [partner, setPartner] = useState<Partner | null>(null);
  const [randomChat, setRandomChat] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationCreatedAt, setConversationCreatedAt] = useState<string | undefined>(undefined);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [incomingConversationId, setIncomingConversationId] = useState<string | null>(null);
  const [pendingCallMode, setPendingCallMode] = useState<CallMode | undefined>(undefined);
  const [directCallUnlocked, setDirectCallUnlocked] = useState<CallMode | null>(null);

  const screenRef = useRef(screen);
  const searchingRef = useRef(searching);
  const historyRef = useRef<Screen[]>([]);
  const lastBackPressRef = useRef<number>(0);
  const lastHomeRedirectRef = useRef<number>(0);
  const friendsRef = useRef(friends);
  const conversationIdRef = useRef(conversationId);
  const incomingCallHandling = useRef<string | null>(null);
  const adAttempting = useRef(false);
  const postPermNextStep = useRef<'start' | 'home'>('home');
  const lastAgePromptAtRef = useRef<number>(0);
  screenRef.current = screen;
  searchingRef.current = searching;
  friendsRef.current = friends;
  conversationIdRef.current = conversationId;

  const verifyVpn = useCallback(async () => {
    setVpnChecking(true);
    try {
      const active = await checkVpnActive();
      setVpnBlocked(active);
      return active;
    } finally {
      setVpnChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadCreatorMode().then(setCreatorMode).catch(() => { });
    void verifyVpn();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void verifyVpn();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void checkVpnActive().then(setVpnBlocked);
    }, 5000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [verifyVpn]);

  const checkAndTriggerPermissions = useCallback(async (nextStepOnDone: 'start' | 'home') => {
    postPermNextStep.current = nextStepOnDone;
    const snap = await getLaunchPermissionSnapshot();
    if (!snap.locationGranted || !snap.notificationGranted) {
      setLaunchStep('permissions');
      return true;
    }
    setLaunchStep(nextStepOnDone === 'start' ? 'start' : null);
    return false;
  }, []);

  useEffect(() => {
    if (!user) {
      setAgeConfirmed(true);
      setAgePromptOpen(false);
      return;
    }
    void loadAgeConfirmed(user.id).then((localOk) => {
      const confirmed = Boolean(user.ageConfirmed || localOk || (user.age && user.age !== 18));
      setAgeConfirmed(confirmed);
      if (confirmed) setAgePromptOpen(false);
    }).catch(() => { });
  }, [user?.id, user?.age, user?.ageConfirmed]);

  // Show periodic age-update popup until the user updates/confirms their age
  useEffect(() => {
    if (!user || ageConfirmed || launchStep !== null || vpnBlocked || adWarning || searching) return;
    if (screen === 'splash' || screen === 'chat' || screen === 'end' || screen === 'matching') return;

    const now = Date.now();
    const waitMs = lastAgePromptAtRef.current === 0 ? 3500 : Math.max(0, 45_000 - (now - lastAgePromptAtRef.current));
    const timer = setTimeout(() => {
      if (!ageConfirmed && launchStep === null && !vpnBlocked && screenRef.current !== 'chat' && screenRef.current !== 'end') {
        lastAgePromptAtRef.current = Date.now();
        setAgePromptOpen(true);
      }
    }, waitMs);
    return () => clearTimeout(timer);
  }, [user?.id, ageConfirmed, launchStep, vpnBlocked, adWarning, searching, screen, agePromptOpen]);

  const navigateTo = useCallback((next: Screen, options?: { replace?: boolean; reset?: boolean }) => {
    const current = screenRef.current;
    if (options?.reset) {
      historyRef.current = [];
      screenRef.current = next;
      setScreen(next);
      return;
    }
    if (current === next) return;
    if (!options?.replace && !NON_HISTORY_SCREENS.includes(current)) {
      const stack = historyRef.current;
      if (stack[stack.length - 1] !== current) {
        stack.push(current);
        if (stack.length > 40) stack.shift();
      }
    }
    screenRef.current = next;
    setScreen(next);
  }, []);

  const popPreviousScreen = useCallback((fallback: Screen = 'home') => {
    const current = screenRef.current;
    const stack = historyRef.current;
    let prev: Screen | undefined;
    while (stack.length > 0) {
      const candidate = stack.pop()!;
      if (candidate !== current && !NON_HISTORY_SCREENS.includes(candidate)) {
        prev = candidate;
        break;
      }
    }
    const target = prev ?? fallback;
    screenRef.current = target;
    setScreen(target);
  }, []);

  const showError = useCallback((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Please try again.';
    Alert.alert('Bloom could not complete that action', message);
  }, []);

  const verifyAds = useCallback(async (checkpoint: api.AdCheckpoint) => {
    const result = await api.checkAdDelivery(checkpoint);
    setAdWarning(!result.allowed);
    return result.allowed;
  }, []);

  const presentDueAd = useCallback(async () => {
    if (adAttempting.current) return;
    adAttempting.current = true;
    try {
      const status = await api.getAdStatus();
      if (!status.due || !status.ticketId) return;
      const { attemptId } = await api.startAdAttempt(status.ticketId);
      const result = await showDueAd(status);
      await api.finishAdAttempt(attemptId, result === 'impression' ? 'impression' : 'failed', result === 'impression' ? undefined : result);
    } catch (error) { showError(error); }
    finally { adAttempting.current = false; }
  }, [showError]);

  const refreshCountsAndUser = useCallback(async () => {
    try {
      const [me, mailMeta, notifMeta] = await Promise.all([
        api.getCurrentUser(),
        api.getMails('general', 'inbox'),
        api.getNotifications(),
      ]);
      if (me) setUser(me);
      setUnreadGeneralMail(mailMeta.unreadGeneral);
      setUnreadCreatorMail(mailMeta.unreadCreator);
      setUnreadNotifications(notifMeta.unreadCount);
    } catch { /* non-blocking background refresh */ }
  }, []);

  const refreshData = useCallback(async () => {
    const [nextPeople, nextFriends, nextConversations, requests] = await Promise.all([
      api.getPeople(),
      api.getFriends(),
      api.getConversations(),
      api.getFriendRequests(),
    ]);
    setPeople(nextPeople);
    setFriends(nextFriends);
    setConversations(nextConversations);
    setIncomingRequests(requests.incoming);
    setOutgoingRequests(requests.outgoing);
    void refreshCountsAndUser();
  }, [refreshCountsAndUser]);

  useEffect(() => {
    if (screen !== 'splash') return;
    let active = true;
    const timer = setTimeout(() => {
      void Promise.all([loadRegisteredGender(), loadGenderDoNotAsk(), api.getCurrentUser()]).then(
        async ([savedGender, doNotAskGender, savedUser]) => {
          if (!active) return;
          const registeredGender = savedGender ?? (savedUser?.gender === 'Man' || savedUser?.gender === 'Woman' ? savedUser.gender : null);
          setGender(registeredGender);
          if (registeredGender && !savedGender) void saveRegisteredGender(registeredGender);
          setUser(savedUser);
          navigateTo('home', { reset: true });
          if (savedUser) {
            try { await refreshData(); } catch (error) { showError(error); }
            void verifyAds('launch').catch(showError);
            // Respect "Do not ask again" checkbox for Male/Female selection; then enforce Location/Notifications check
            if (!doNotAskGender) {
              setReturningGenderCheck(true);
              setLaunchStep('gender');
            } else {
              void checkAndTriggerPermissions('home');
            }
          } else {
            setReturningGenderCheck(false);
            setLaunchStep('terms');
          }
        }
      ).catch((error) => {
        if (active) {
          navigateTo('home', { reset: true });
          setLaunchStep('terms');
          showError(error);
        }
      });
    }, 900);
    return () => { active = false; clearTimeout(timer); };
  }, [navigateTo, refreshData, screen, showError, verifyAds]);

  useEffect(() => {
    if (!user) return;
    return api.connectRealtime((event) => {
      if (event.type === 'friend.added' || event.type === 'friend.requested') void refreshData().catch(showError);
      if (event.type === 'mail.received' || event.type === 'coins.received' || event.type === 'dating.mutual' || event.type === 'dating.liked') {
        void refreshCountsAndUser();
      }
      if (event.type === 'ad.due') setTimeout(() => { void presentDueAd(); }, 400);
      if (event.type === 'conversation.expired' && event.conversationId) {
        setConversations((current) => current.filter((item) => item.id !== event.conversationId));
        if (event.conversationId === conversationIdRef.current && screenRef.current === 'chat') {
          setRandomChat(false); setPartner(null); setConversationId(null); conversationIdRef.current = null; setConversationCreatedAt(undefined); popPreviousScreen('home');
        }
      }
      if (event.type === 'match.ended' && event.conversationId === conversationIdRef.current && screenRef.current === 'chat') {
        setRandomChat(false);
        setPartner(null);
        setConversationId(null);
        conversationIdRef.current = null;
        setConversationCreatedAt(undefined);
        popPreviousScreen('home');
        searchingRef.current = true;
        setSearching(true);
      }
      if (event.type === 'match.invite' && event.conversationId && !(screenRef.current === 'chat' && conversationIdRef.current === event.conversationId)) {
        const matchedConversationId = String(event.conversationId);
        if (!searchingRef.current && screenRef.current !== 'matching') { void api.endMatch(matchedConversationId).catch(showError); return; }
        void api.getConversations().then((items) => {
          const conversation = items.find((item) => item.id === matchedConversationId);
          if (!conversation || (screenRef.current === 'chat' && conversationIdRef.current === matchedConversationId)) return;
          setConversations(items);
          setPeople((current) => current.filter((person) => person.id !== conversation.partner.id));
          setPartner(conversation.partner);
          setRandomChat(true);
          conversationIdRef.current = conversation.id;
          setConversationId(conversation.id);
          setConversationCreatedAt(conversation.createdAt ?? event.createdAt ?? new Date().toISOString());
          setIncomingCall(null);
          setIncomingConversationId(null);
          searchingRef.current = false;
          setSearching(false);
          navigateTo('chat');
        }).catch(showError);
      }
      if (event.type === 'call.invite' && event.conversationId && event.fromUserId && !(screenRef.current === 'chat' && conversationIdRef.current === event.conversationId)) {
        const callId = String(event.payload?.callId ?? '');
        if (!callId || incomingCallHandling.current === callId) return;
        incomingCallHandling.current = callId;
        void api.getConversations().then((items) => {
          const conversation = items.find((item) => item.id === event.conversationId);
          if (!conversation) return;
          setConversations(items);
          setPartner(conversation.partner);
          setRandomChat(!friendsRef.current.some((friend) => friend.id === conversation.partner.id));
          setConversationId(conversation.id);
          setConversationCreatedAt(conversation.createdAt);
          setIncomingConversationId(conversation.id);
          setIncomingCall({ callId, mode: event.payload?.mode === 'Video' ? 'Video' : 'Voice' });
          navigateTo('chat');
        }).catch(showError).finally(() => { incomingCallHandling.current = null; });
      }
    });
  }, [user?.id, navigateTo, popPreviousScreen, refreshData, refreshCountsAndUser, showError, presentDueAd]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let latestRequest = 0;
    const reconcileConversations = async () => {
      const requestId = ++latestRequest;
      const openIdAtStart = conversationIdRef.current;
      try {
        const current = await api.getConversations();
        if (!active || requestId !== latestRequest) return;
        setConversations(current);
        if (screenRef.current === 'chat' && openIdAtStart && conversationIdRef.current === openIdAtStart && !current.some((item) => item.id === openIdAtStart)) {
          setRandomChat(false);
          setPartner(null);
          setConversationId(null);
          conversationIdRef.current = null;
          setConversationCreatedAt(undefined);
          popPreviousScreen('home');
        }
      } catch {
        // A temporary connection loss should not interrupt an open chat.
      }
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void reconcileConversations();
        void refreshCountsAndUser();
        void verifyAds('resume').catch(() => { });
        if (screenRef.current === 'home' || screenRef.current === 'end') void presentDueAd();
      }
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void reconcileConversations();
    }, 60_000);
    return () => { active = false; subscription.remove(); clearInterval(timer); };
  }, [user?.id, popPreviousScreen, presentDueAd, verifyAds, refreshCountsAndUser]);

  const register = useCallback(async (selectedGender: RegisteredGender) => {
    const nextUser = await api.createSession(selectedGender);
    setUser(nextUser);
    setGender(selectedGender);
    await saveRegisteredGender(selectedGender);
    void refreshData().catch(showError);
    return nextUser;
  }, [refreshData, showError]);

  const goHome = useCallback(() => { navigateTo('home', { reset: true }); }, [navigateTo]);
  const clearIncomingCall = useCallback(() => { setIncomingCall(null); setIncomingConversationId(null); }, []);
  const matchFound = useCallback((person: Partner) => {
    setPeople((current) => current.filter((item) => item.id !== person.id));
    setPartner(person);
    setRandomChat(true);
    searchingRef.current = false;
    setSearching(false);
    if (requestedMode === 'Voice' || requestedMode === 'Video') {
      if (user?.premium || directCallUnlocked === requestedMode || directCallUnlocked === 'Video') {
        setPendingCallMode(requestedMode);
      }
    }
    navigateTo('chat');
  }, [directCallUnlocked, navigateTo, requestedMode, user?.premium]);

  const findMatch = useCallback(async (): Promise<Partner | null> => {
    const result = await api.createMatch(preference, requestedMode);
    if ('waiting' in result) {
      if (!searchingRef.current && screenRef.current !== 'matching') void api.leaveMatchQueue().catch(showError);
      return null;
    }
    if (!searchingRef.current && screenRef.current !== 'matching') {
      if (screenRef.current !== 'chat' || conversationIdRef.current !== result.conversationId) void api.endMatch(result.conversationId).catch(showError);
      return null;
    }
    setUser(result.user);
    conversationIdRef.current = result.conversationId;
    setConversationId(result.conversationId);
    setConversationCreatedAt(result.createdAt);
    return result.partner;
  }, [preference, requestedMode, showError]);

  const cancelMatching = useCallback(() => {
    searchingRef.current = false;
    setSearching(false);
    void api.leaveMatchQueue().catch(showError);
    if (screenRef.current === 'matching') popPreviousScreen('home');
  }, [popPreviousScreen, showError]);

  const startMatching = useCallback((selected: MatchPreference) => {
    void (async () => {
      try {
        await presentDueAd();
        if (!(await verifyAds('start_chat'))) return;
        setPreference(selected);
        setPreferenceOpen(false);
        // Stay on the SAME screen and show the in-place blooming logo animation!
        searchingRef.current = true;
        setSearching(true);
      } catch (error) { showError(error); }
    })();
  }, [presentDueAd, showError, verifyAds]);

  const endCurrentMatch = useCallback(async () => {
    if (conversationId && randomChat) {
      setRandomChat(false);
      try { await api.endMatch(conversationId); await presentDueAd(); } catch (error) { showError(error); }
    }
  }, [conversationId, randomChat, presentDueAd, showError]);

  const nextMatch = useCallback(() => {
    void (async () => {
      await endCurrentMatch();
      setPartner(null);
      setConversationId(null);
      conversationIdRef.current = null;
      setConversationCreatedAt(undefined);
      popPreviousScreen('home');
      try {
        if (await verifyAds('start_chat')) {
          searchingRef.current = true;
          setSearching(true);
        }
      }
      catch (error) { showError(error); }
    })();
  }, [endCurrentMatch, popPreviousScreen, showError, verifyAds]);

  const openFriendChat = useCallback(async (person: Partner, initialCallMode?: CallMode) => {
    try {
      const result = await api.openConversation(person.id);
      const userIsPremium = Boolean(user?.premium);
      if (initialCallMode) {
        const unlocked =
          userIsPremium ||
          (initialCallMode === 'Voice' ? result.callUnlocks.audioUnlocked : result.callUnlocks.videoUnlocked);
        if (!unlocked) {
          const remaining = initialCallMode === 'Voice'
            ? result.callUnlocks.audioRemainingSeconds
            : result.callUnlocks.videoRemainingSeconds;
          const mins = Math.floor(remaining / 60);
          const secs = remaining % 60;
          const timeLeft = `${mins}:${String(secs).padStart(2, '0')}`;
          Alert.alert(
            initialCallMode === 'Video' ? 'Video Call — 2 Min Chat or Premium' : 'Audio Call — 1 Min Chat or Premium',
            `Free users unlock ${initialCallMode === 'Video' ? 'Video' : 'Audio'} Call after ${initialCallMode === 'Video' ? '2 minutes' : '1 minute'} of chatting (${timeLeft} remaining). Upgrade to Bloom Premium to call immediately without waiting.`,
            [
              {
                text: 'Open Text Chat',
                onPress: () => {
                  setPartner(result.partner);
                  setRandomChat(false);
                  conversationIdRef.current = result.conversationId;
                  setConversationId(result.conversationId);
                  setConversationCreatedAt(result.createdAt);
                  setPendingCallMode(undefined);
                  navigateTo('chat');
                },
              },
              { text: 'Get Premium', onPress: () => openPlans('upgrade') },
            ]
          );
          return;
        }
      }
      setPartner(result.partner);
      setRandomChat(false);
      conversationIdRef.current = result.conversationId;
      setConversationId(result.conversationId);
      setConversationCreatedAt(result.createdAt);
      setPendingCallMode(initialCallMode);
      navigateTo('chat');
    } catch (error) { showError(error); }
  }, [navigateTo, showError, user?.premium]);

  const addFriend = useCallback(async (person: Partner) => {
    try {
      const result = await api.addFriend(person.id);
      if (result.status === 'pending') setOutgoingRequests((current) => current.includes(person.id) ? current : [...current, person.id]);
      else void refreshData();
    } catch (error) { showError(error); }
  }, [refreshData, showError]);

  const acceptFriend = useCallback(async (person: Partner) => {
    try { await api.acceptFriendRequest(person.id); await refreshData(); }
    catch (error) { showError(error); }
  }, [refreshData, showError]);

  const declineFriend = useCallback(async (person: Partner) => {
    try { await api.declineFriendRequest(person.id); setIncomingRequests((current) => current.filter((item) => item.id !== person.id)); }
    catch (error) { showError(error); }
  }, [showError]);

  const blockPartner = useCallback(async (person: Partner) => {
    try {
      await api.blockUser(person.id);
      setFriends((current) => current.filter((item) => item.id !== person.id));
      setPeople((current) => current.filter((item) => item.id !== person.id));
      if (screenRef.current === 'chat' || screenRef.current === 'end') {
        setRandomChat(false);
        setPartner(null);
        setConversationId(null);
        conversationIdRef.current = null;
        setConversationCreatedAt(undefined);
        popPreviousScreen('home');
      }
    } catch (error) { showError(error); }
  }, [popPreviousScreen, showError]);

  const sharePoints = useCallback(async (person: Partner, amount: number) => {
    try { const nextUser = await api.transferPoints(person.id, amount); setUser(nextUser); }
    catch (error) { showError(error); throw error; }
  }, [showError]);

  const openPlans = (origin: 'launch' | 'upgrade') => { setPlanOrigin(origin); setPreferenceOpen(false); setLaunchStep('plans'); };
  const finishPlans = useCallback(async (subscribed: boolean, _plan = 'monthly') => {
    if (subscribed) {
      Alert.alert('Premium billing is coming soon', 'Bloom will not activate a test subscription. Play Store and App Store billing must be connected before real purchases are enabled.');
      return;
    }
    setLaunchStep(planOrigin === 'launch' ? 'start' : null);
  }, [planOrigin]);

  const goBack = useCallback((): boolean => {
    if (vpnBlocked) {
      return true;
    }
    if (agePromptOpen) {
      setAgePromptOpen(false);
      return true;
    }
    if (menuOpen) {
      setMenuOpen(false);
      return true;
    }
    if (preferenceOpen) {
      setPreferenceOpen(false);
      return true;
    }
    if (searchingRef.current) {
      cancelMatching();
      return true;
    }
    if (adWarning) {
      return true;
    }
    if (launchStep === 'plans') {
      void finishPlans(false);
      return true;
    }
    if (launchStep !== null) {
      return true;
    }
    const current = screenRef.current;
    if (current === 'splash') return true;

    const nowMs = Date.now();
    // Double-click Back on any non-Home page navigates directly to Home
    if (current !== 'home') {
      const isDoubleBack = nowMs - lastBackPressRef.current < 450;
      if (isDoubleBack) {
        lastBackPressRef.current = 0;
        lastHomeRedirectRef.current = nowMs;
        if (current === 'matching') void api.leaveMatchQueue().catch(showError);
        if (current === 'chat') {
          if (randomChat) void endCurrentMatch();
          setPartner(null);
          setConversationId(null);
          conversationIdRef.current = null;
          setConversationCreatedAt(undefined);
          setIncomingCall(null);
          setIncomingConversationId(null);
          setPendingCallMode(undefined);
        }
        if (current === 'end') {
          setPartner(null);
          setConversationId(null);
          conversationIdRef.current = null;
          setConversationCreatedAt(undefined);
        }
        navigateTo('home', { reset: true });
        return true;
      }
      lastBackPressRef.current = nowMs;
    }

    if (current === 'matching') {
      void api.leaveMatchQueue().catch(showError);
      popPreviousScreen('home');
      return true;
    }
    if (current === 'chat') {
      if (randomChat) void endCurrentMatch();
      setPartner(null);
      setConversationId(null);
      conversationIdRef.current = null;
      setConversationCreatedAt(undefined);
      setIncomingCall(null);
      setIncomingConversationId(null);
      setPendingCallMode(undefined);
      popPreviousScreen('home');
      return true;
    }
    if (current === 'end') {
      setPartner(null);
      setConversationId(null);
      conversationIdRef.current = null;
      setConversationCreatedAt(undefined);
      popPreviousScreen('home');
      return true;
    }
    if (historyRef.current.length > 0) {
      popPreviousScreen('home');
      return true;
    }
    if (current !== 'home') {
      lastHomeRedirectRef.current = nowMs;
      navigateTo('home', { reset: true });
      return true;
    }
    // Prevent accidental app closure right after returning/double-backing to Home
    if (nowMs - lastHomeRedirectRef.current < 1000) {
      return true;
    }
    return false;
  }, [adWarning, agePromptOpen, cancelMatching, endCurrentMatch, finishPlans, launchStep, menuOpen, navigateTo, popPreviousScreen, preferenceOpen, randomChat, showError, vpnBlocked]);

  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  const handleBack = useCallback(() => {
    goBackRef.current();
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => goBackRef.current());
    return () => subscription.remove();
  }, []);

  const navigateMenu = async (destination: MenuDestination) => {
    const creatorMap: Partial<Record<MenuDestination, CreatorSection>> = {
      creator: 'all',
      creator_verification: 'verification',
      creator_criteria: 'criteria',
      creator_kyc: 'kyc',
      creator_wallet: 'wallet',
      creator_eligibility: 'eligibility',
      creator_restriction: 'restriction',
      creator_subscription: 'subscription',
    };
    const mappedSection = creatorMap[destination];
    if (mappedSection) {
      setCreatorSection(mappedSection);
      navigateTo('creator');
      return;
    }
    const target: Screen = destination === 'friends' ? 'chats' : (destination as Screen);
    navigateTo(target);
    try {
      if (target === 'chats') await refreshData();
      if (target === 'search' || target === 'suggestions') setPeople(await api.getPeople());
    } catch (error) { showError(error); }
  };

  const premium = user?.premium ?? false;
  const points = user?.points ?? 0;
  const coins = user?.coins ?? 0;
  const approvedFriendIds = friends.map((item) => item.id);
  const friendConversations = conversations.filter(
    (item, index, all) => friends.some((friend) => friend.id === item.partner.id) && all.findIndex((other) => other.partner.id === item.partner.id) === index
  );

  let content: React.ReactNode;
  if (screen === 'splash') content = <SplashScreen />;
  else if (screen === 'matching') content = <RandomMatchScreen mode={requestedMode} mood={`${requestedMode} ${preference} match`} preference={preference} onFindMatch={findMatch} onCancel={cancelMatching} onMatch={matchFound} />;
  else if (screen === 'chat' && partner && conversationId && user) content = (
    <ChatScreen
      partner={partner}
      conversationId={conversationId}
      conversationCreatedAt={conversationCreatedAt}
      currentUserId={user.id}
      currentUserAvatar={user.avatar}
      currentUserGender={user.gender}
      mode="Text"
      initialCallMode={pendingCallMode}
      directCallUnlocked={directCallUnlocked}
      onInitialCallHandled={() => setPendingCallMode(undefined)}
      incomingCall={incomingConversationId === conversationId ? incomingCall : null}
      onIncomingCallHandled={clearIncomingCall}
      topic={`${preference} match`}
      premium={premium}
      points={points}
      isFriend={friends.some((item) => item.id === partner.id)}
      friendPending={outgoingRequests.includes(partner.id)}
      onAddFriend={() => addFriend(partner)}
      onSharePoints={(amount) => sharePoints(partner, amount)}
      onPremium={() => openPlans('upgrade')}
      onBlock={() => blockPartner(partner)}
      onUserUpdate={setUser}
      onCoinsSent={() => { void refreshCountsAndUser(); }}
      onBack={handleBack}
      onEnd={() => { navigateTo('end', { replace: true }); void endCurrentMatch(); }}
      onNext={nextMatch}
    />
  );
  else if (screen === 'end' && partner) content = <EndChatScreen partner={partner} conversationId={conversationId ?? undefined} onNext={nextMatch} onBack={handleBack} onHome={goHome} onBlock={blockPartner} />;
  else if (screen === 'chats' || screen === 'friends') content = <FriendsScreen key="chats-unified" initialView="Chats" premium={premium} people={friends} requests={incomingRequests} conversations={friendConversations} onAcceptRequest={acceptFriend} onDeclineRequest={declineFriend} onBack={handleBack} onOpenChat={openFriendChat} onOpenBlocked={() => navigateTo('blocked')} onAddFriend={addFriend} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'create') content = <ComingSoonScreen onBack={handleBack} />;
  else if (screen === 'search') content = <PeopleScreen key="search" title="Explore" premium={premium} people={people} outgoingRequests={outgoingRequests} approvedFriendIds={approvedFriendIds} onBack={handleBack} onOpenChat={openFriendChat} onAddFriend={addFriend} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onOpenNearby={() => navigateTo('nearby')} onOpenDating={() => navigateTo('dating')} onOpenHistory={() => navigateTo('history')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'suggestions') content = <PeopleScreen key="suggestions" title="Add New Friend" premium={premium} people={people} outgoingRequests={outgoingRequests} approvedFriendIds={approvedFriendIds} onBack={handleBack} onOpenChat={openFriendChat} onAddFriend={addFriend} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onOpenNearby={() => navigateTo('nearby')} onOpenDating={() => navigateTo('dating')} onOpenHistory={() => navigateTo('history')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'nearby' && user) content = <NearbyScreen user={user} premium={premium} approvedFriendIds={approvedFriendIds} outgoingRequests={outgoingRequests} onBack={handleBack} onUserUpdate={setUser} onAddFriend={addFriend} onOpenChat={openFriendChat} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'dating') content = <DatingCardsScreen premium={premium} approvedFriendIds={approvedFriendIds} outgoingRequests={outgoingRequests} onBack={handleBack} onAddFriend={addFriend} onOpenChat={openFriendChat} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'history') content = <MatchHistoryScreen premium={premium} approvedFriendIds={approvedFriendIds} outgoingRequests={outgoingRequests} onBack={handleBack} onUpgradePremium={() => openPlans('upgrade')} onAddFriend={addFriend} onOpenChat={openFriendChat} onBlock={blockPartner} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'liked') content = <LikedScreen premium={premium} approvedFriendIds={approvedFriendIds} outgoingRequests={outgoingRequests} onBack={handleBack} onAddFriend={addFriend} onOpenChat={openFriendChat} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'review') content = <ReviewScreen onBack={handleBack} />;
  else if (screen === 'mailbox') content = <MailboxScreen key="mailbox-general" initialMailbox="general" premium={premium} approvedFriendIds={approvedFriendIds} outgoingRequests={outgoingRequests} onBack={handleBack} onOpenCreator={() => navigateTo('creator')} onAddFriend={addFriend} onOpenChat={openFriendChat} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'creator_mailbox') content = <MailboxScreen key="mailbox-creator" initialMailbox="creator" premium={premium} approvedFriendIds={approvedFriendIds} outgoingRequests={outgoingRequests} onBack={handleBack} onOpenCreator={() => navigateTo('creator')} onAddFriend={addFriend} onOpenChat={openFriendChat} onBlock={blockPartner} onUpgradePremium={() => openPlans('upgrade')} onCoinsSent={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'blocked') content = <BlockedUsersScreen onBack={handleBack} onUnblocked={() => { void refreshData().catch(() => { }); }} />;
  else if (screen === 'faqs') content = <FaqScreen onBack={handleBack} />;
  else if (screen === 'wallet') content = <WalletScreen friends={friends} people={people} onBack={handleBack} onOpenCreator={() => navigateTo('creator')} onBalanceChanged={() => { void refreshCountsAndUser(); }} />;
  else if (screen === 'settings') content = (
    <SettingsScreen
      theme={user?.theme ?? 'light'}
      fontScale={user?.fontScale ?? 1}
      locationConsent={user?.locationConsent ?? true}
      onToggleLocationConsent={async (consent) => {
        const updated = await api.updateLocation({ locationConsent: consent });
        setUser(updated);
      }}
      onOpenProfile={() => navigateTo('profile')}
      onOpenLiked={() => navigateTo('liked')}
      onOpenBlocked={() => navigateTo('blocked')}
      onOpenFaq={() => navigateTo('faqs')}
      onPreferences={async (preferences) => {
        const updated = await api.updatePreferences(preferences);
        setUser(updated);
      }}
      onBack={handleBack}
      onRestart={async () => {
        await Promise.all([clearRegistration(), api.clearApiSession()]);
        setGender(null);
        setUser(null);
        setFriends([]);
        setConversations([]);
        setPartner(null);
        setConversationId(null);
        conversationIdRef.current = null;
        setConversationCreatedAt(undefined);
        setIncomingCall(null);
        setIncomingConversationId(null);
        setPreferenceOpen(false);
        searchingRef.current = false;
        setSearching(false);
        setMenuOpen(false);
        setReturningGenderCheck(false);
        navigateTo('home', { reset: true });
        setLaunchStep('terms');
      }}
    />
  );
  else if (screen === 'profile' && user) content = (
    <ProfileScreen
      user={user}
      ageConfirmed={ageConfirmed}
      unreadGeneralMail={unreadGeneralMail}
      unreadCreatorMail={unreadCreatorMail}
      onBack={handleBack}
      onSettings={() => navigateTo('settings')}
      onFindMatch={() => { setRequestedMode('Text'); setPreferenceOpen(true); }}
      onUserUpdate={setUser}
      onAgeConfirmed={() => {
        setAgeConfirmed(true);
        setAgePromptOpen(false);
        void saveAgeConfirmed(user.id, true);
      }}
      onOpenMailbox={() => navigateTo('mailbox')}
      onOpenCreatorMailbox={() => navigateTo('creator_mailbox')}
      onOpenWallet={() => navigateTo('wallet')}
      onOpenCreator={() => { setCreatorSection('all'); navigateTo('creator'); }}
      onOpenBlocked={() => navigateTo('blocked')}
      onOpenFaq={() => navigateTo('faqs')}
    />
  );
  else if (screen === 'creator' && user) content = (
    <CreatorScreen
      initialSection={creatorSection}
      unreadCreatorMail={unreadCreatorMail}
      onBack={handleBack}
      onOpenCreatorMailbox={() => navigateTo('creator_mailbox')}
      onOpenWallet={() => navigateTo('wallet')}
      onBalanceChanged={() => { void refreshCountsAndUser(); }}
    />
  );
  else if (screen === 'notifications') content = (
    <NotificationsScreen
      onBack={handleBack}
      onAllRead={() => setUnreadNotifications(0)}
    />
  );
  else content = (
    <HomeScreen
      premium={premium}
      theme={user?.theme ?? 'light'}
      points={points}
      coins={coins}
      unreadNotifications={unreadNotifications}
      people={people}
      approvedFriendIds={approvedFriendIds}
      outgoingRequests={outgoingRequests}
      onOpenMenu={() => setMenuOpen(true)}
      onToggleTheme={() => {
        if (!user) { setLaunchStep('terms'); return; }
        const nextTheme = user.theme === 'dark' ? 'light' : 'dark';
        void api.updatePreferences({ theme: nextTheme }).then(setUser).catch(showError);
      }}
      onStartChat={(mode) => {
        if (!user) { setLaunchStep('terms'); return; }
        if (mode === 'Text') {
          setDirectCallUnlocked(null);
          void verifyAds('start_chat').then((allowed) => {
            if (allowed) { setRequestedMode('Text'); setPreferenceOpen(true); }
          }).catch(showError);
          return;
        }
        // Direct Voice / Video from Homepage requires active Premium OR Coins (10 Coins for Voice, 20 Coins for Video).
        // Text chat remains completely free with the 3m Audio / 5m Video unlock timer unchanged.
        if (premium) {
          setDirectCallUnlocked(mode);
          void verifyAds('start_chat').then((allowed) => {
            if (allowed) { setRequestedMode(mode); setPreferenceOpen(true); }
          }).catch(showError);
          return;
        }
        const cost = mode === 'Video' ? 20 : 10;
        const waitText = mode === 'Video' ? '2 minutes' : '1 minute';
        Alert.alert(
          `Direct ${mode} Call`,
          `Text chat is free (${mode === 'Video' ? 'Video' : 'Audio'} unlocks after ${waitText} of chatting). To start a Direct ${mode} Call right away, use ${cost} Coins (balance: ${coins} Coins) or upgrade to Bloom Premium.`,
          [
            {
              text: coins >= cost ? `Use ${cost} Coins` : `Get Coins (${cost} needed)`,
              onPress: () => {
                if (coins < cost) {
                  navigateTo('wallet');
                  return;
                }
                void (async () => {
                  try {
                    const allowed = await verifyAds('start_chat');
                    if (!allowed) return;
                    await api.unlockDirectCall(mode);
                    await refreshCountsAndUser();
                    setDirectCallUnlocked(mode);
                    setRequestedMode(mode);
                    setPreferenceOpen(true);
                  } catch (error) {
                    showError(error);
                  }
                })();
              },
            },
            { text: 'Get Premium', onPress: () => openPlans('upgrade') },
            {
              text: 'Free Text Chat',
              style: 'cancel',
              onPress: () => {
                setDirectCallUnlocked(null);
                void verifyAds('start_chat').then((allowed) => {
                  if (allowed) { setRequestedMode('Text'); setPreferenceOpen(true); }
                }).catch(showError);
              },
            },
          ]
        );
      }}
      onOpenNotifications={() => navigateTo('notifications')}
      onOpenNearby={() => navigateTo('nearby')}
      onOpenDating={() => navigateTo('dating')}
      onOpenHistory={() => navigateTo('history')}
      onOpenWallet={() => navigateTo('wallet')}
      onOpenFaq={() => navigateTo('faqs')}
      onAddFriend={addFriend}
      onOpenChat={openFriendChat}
      onBlock={blockPartner}
      onUpgradePremium={() => openPlans('upgrade')}
      onCoinsSent={() => { void refreshCountsAndUser(); }}
    />
  );

  const dark = screen === 'splash' || screen === 'matching';
  const navigationScreens: Screen[] = [
    'home', 'friends', 'chats', 'create', 'search', 'suggestions', 'nearby', 'dating',
    'history', 'liked', 'review', 'mailbox', 'creator_mailbox', 'blocked', 'faqs', 'wallet',
    'settings', 'profile', 'creator', 'notifications',
  ];
  const showNavigation = Boolean(user && !launchStep && navigationScreens.includes(screen));
  const activeTab: BottomTab =
    screen === 'create' ? 'create'
      : screen === 'chats' || screen === 'friends' ? 'chats'
        : screen === 'search' || screen === 'suggestions' || screen === 'nearby' || screen === 'dating' || screen === 'liked' ? 'search'
          : screen === 'profile' || screen === 'settings' || screen === 'creator' || screen === 'wallet' || screen === 'mailbox' || screen === 'creator_mailbox' || screen === 'blocked' || screen === 'faqs' || screen === 'history' || screen === 'review' ? 'profile'
            : 'home';

  const selectTab = (tab: BottomTab) => {
    setMenuOpen(false);
    if (tab === 'home') { goHome(); return; }
    if (tab === 'profile') { navigateTo('profile'); return; }
    if (tab === 'create') { navigateTo('create'); return; }
    void navigateMenu(tab as MenuDestination);
  };

  return (
    <SafeAreaProvider>
      <AppearanceProvider value={{ theme: user?.theme ?? 'light', fontScale: user?.fontScale ?? 1 }}>
        <View style={[styles.desktop, user?.theme === 'dark' && { backgroundColor: '#180F18' }]}>
          <KeyboardSafeView style={[styles.app, user?.theme === 'dark' && { backgroundColor: '#180F18' }]}>
            <StatusBar style={dark || user?.theme === 'dark' ? 'light' : 'dark'} />
            {vpnBlocked ? (
              <VpnBlockScreen checking={vpnChecking} onRetry={() => { void verifyVpn(); }} />
            ) : (
              <>
                {content}
                {showNavigation && !keyboard.visible && <BottomNavigation active={activeTab} onSelect={selectTab} />}

                <LaunchFlow
                  step={launchStep}
                  bloomId={user?.bloomId}
                  initialGender={gender}
                  returningUser={returningGenderCheck}
                  onTermsAccepted={async () => {
                    try {
                      const doNotAsk = await loadGenderDoNotAsk();
                      if (gender && doNotAsk && !user) await register(gender);
                      setAdWarning(false);
                      setReturningGenderCheck(false);
                      if (gender && doNotAsk) {
                        await checkAndTriggerPermissions('start');
                      } else {
                        setLaunchStep('gender');
                      }
                    } catch (error) { showError(error); }
                  }}
                  onGenderSelected={async (selected, doNotAskAgain) => {
                    try {
                      await saveRegisteredGender(selected);
                      await saveGenderDoNotAsk(doNotAskAgain);
                      setGender(selected);
                      if (user) {
                        if (user.gender !== selected) {
                          const updated = await api.updateProfile({ gender: selected });
                          setUser(updated);
                        }
                        const nextFlow = returningGenderCheck ? 'home' : 'start';
                        setReturningGenderCheck(false);
                        await checkAndTriggerPermissions(nextFlow);
                      } else {
                        await register(selected);
                        void verifyAds('gender').catch(showError);
                        setReturningGenderCheck(false);
                        await checkAndTriggerPermissions('start');
                      }
                    } catch (error) { showError(error); }
                  }}
                  onPermissionsComplete={async ({ locationGranted }) => {
                    if (locationGranted) {
                      void detectCurrentLocation()
                        .then((loc) =>
                          api.updateLocation({
                            latitude: loc.latitude,
                            longitude: loc.longitude,
                            city: loc.city,
                            area: loc.area,
                            country: loc.country,
                            countryCode: loc.countryCode,
                            originCountry: loc.country,
                            originCountryCode: loc.countryCode,
                            locationConsent: true,
                          })
                        )
                        .then(setUser)
                        .catch(() => { });
                    }
                    setLaunchStep(postPermNextStep.current === 'start' ? 'start' : null);
                  }}
                  onSubscribe={(plan) => { void finishPlans(true, plan); }}
                  onSkipPlans={() => { void finishPlans(false); }}
                  onStart={() => {
                    void verifyAds('start_chat').then((allowed) => {
                      if (allowed) { setLaunchStep(null); setPreferenceOpen(true); }
                    }).catch(showError);
                  }}
                />

                <MatchPreferenceModal
                  visible={preferenceOpen && launchStep === null}
                  premium={premium}
                  points={points}
                  onClose={() => setPreferenceOpen(false)}
                  onSelect={startMatching}
                  onSubscribe={() => openPlans('upgrade')}
                  onSpendPoints={startMatching}
                />

                <BloomingMatchOverlay
                  visible={searching && launchStep === null}
                  mode={requestedMode}
                  preference={preference}
                  onFindMatch={findMatch}
                  onCancel={cancelMatching}
                  onMatch={matchFound}
                />

                <AgePromptModal
                  visible={Boolean(user && agePromptOpen && !ageConfirmed && launchStep === null && !preferenceOpen && !menuOpen)}
                  currentAge={user?.age ?? 18}
                  saving={ageSaving}
                  onSaveAge={async (newAge) => {
                    if (!user) return;
                    setAgeSaving(true);
                    try {
                      const updated = await api.updateProfile({ age: newAge, ageConfirmed: true });
                      setUser(updated);
                      await saveAgeConfirmed(user.id, true);
                      setAgeConfirmed(true);
                      setAgePromptOpen(false);
                    } catch (error) {
                      showError(error);
                    } finally {
                      setAgeSaving(false);
                    }
                  }}
                  onDismiss={() => {
                    lastAgePromptAtRef.current = Date.now();
                    setAgePromptOpen(false);
                  }}
                />

                <BloomingMatchOverlay
                  visible={searching && launchStep === null}
                  mode={requestedMode}
                  preference={preference}
                  onFindMatch={findMatch}
                  onCancel={cancelMatching}
                  onMatch={matchFound}
                />

                <MenuDrawer
                  visible={menuOpen && launchStep === null}
                  creatorMode={creatorMode}
                  premium={premium}
                  points={points}
                  coins={coins}
                  unreadGeneralMail={unreadGeneralMail}
                  unreadCreatorMail={unreadCreatorMail}
                  onToggleCreatorMode={(next) => {
                    setCreatorMode(next);
                    void saveCreatorMode(next);
                  }}
                  onClose={() => setMenuOpen(false)}
                  onNavigate={(destination) => {
                    if (destination === 'profile') { navigateTo('profile'); return; }
                    void navigateMenu(destination);
                  }}
                />

                <AdBlockWarning
                  visible={adWarning}
                  busy={adChecking}
                  onRetry={() => {
                    setAdChecking(true);
                    void (user ? verifyAds('retry') : api.checkAdsBeforeRegistration().then((allowed) => { setAdWarning(!allowed); return allowed; }))
                      .catch(showError)
                      .finally(() => setAdChecking(false));
                  }}
                  onPremium={() => { setAdWarning(false); openPlans('upgrade'); }}
                />
              </>
            )}
          </KeyboardSafeView>
        </View>
      </AppearanceProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  desktop: { flex: 1, alignItems: 'center', backgroundColor: Platform.OS === 'web' ? '#E9DDE2' : '#FFF8F8' },
  app: { flex: 1, width: '100%', maxWidth: 500, backgroundColor: '#FFF8F8', overflow: 'hidden' },
});
