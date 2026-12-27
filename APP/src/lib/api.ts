import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Alert, AppState, Platform } from 'react-native';
import { mailWords, MAIL_WORD_LIMIT } from './mailPolicy';
import type {
  BlockedPartner,
  CallUnlocks,
  ChatMessage,
  ChatMode,
  CoinTransactionItem,
  CoinVoucherItem,
  CoinWalletStats,
  ConversationSummary,
  MailItem,
  MailboxType,
  MatchHistoryItem,
  NotificationItem,
  Partner,
  SessionUser,
  UserProfileDetail,
} from '../types/chat';
import type { MatchPreference } from '../components/MatchPreferenceModal';

const TOKEN_KEY = 'bloom_api_token';
const PUSH_TOKEN_KEY = 'bloom_push_token';
export async function getSavedPushToken() { return Platform.OS === 'web' ? null : SecureStore.getItemAsync(PUSH_TOKEN_KEY); }
export async function savePushToken(token: string | null) {
  if (Platform.OS === 'web') return;
  if (token) await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token); else await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
}
export async function registerPushDevice(token: string, platform: 'android' | 'ios', userId: string) {
  return request<null>('/me/push-devices', { method: 'POST', body: JSON.stringify({ token, platform, userId }) });
}
export async function unregisterPushDevice(token: string) {
  return request<null>('/me/push-devices', { method: 'DELETE', body: JSON.stringify({ token }) });
}
export async function getCallInvitation(conversationId: string) {
  return request<{ invitation: { callId: string; senderId: string; mode: 'Voice' | 'Video'; expiresAt: number } | null }>(`/conversations/${encodeURIComponent(conversationId)}/call-invitation`);
}
const PRODUCTION_API_URL = 'https://bloom-chatapp.onrender.com';
type IceServerConfig = { urls: string | string[]; username?: string; credential?: string };
// This value is the server origin; API requests below add `/api/v1` themselves.
// Strip an accidentally supplied API prefix so builds configured with either
// the origin or its `/api` URL don't request `/api/api/v1/...`.
const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/$/, '').replace(/\/api(?:\/v1)?$/i, '') || undefined;
const DEV_API_ORIGINS = [
  ...(configuredUrl ? [configuredUrl] : []),
  ...(Platform.OS === 'android' ? ['http://localhost:5000', 'http://10.0.2.2:5000'] : ['http://localhost:5000']),
  PRODUCTION_API_URL,
];
const API_ORIGINS = [...new Set(__DEV__ ? DEV_API_ORIGINS : [configuredUrl ?? PRODUCTION_API_URL])];
let activeApiOrigin = API_ORIGINS[0];
const realtimeSockets = new Set<WebSocket>();
const pendingRealtimeEvents: unknown[] = [];
const friendRequestCancelListeners = new Set<(receiverId: string) => void>();
const friendshipChangeListeners = new Set<(partnerId: string) => void>();
const relationshipListeners = new Set<(partnerId: string | null, source: 'local' | 'remote') => void>();
export function onRelationshipChanged(listener: (partnerId: string | null, source: 'local' | 'remote') => void) {
  relationshipListeners.add(listener);
  return () => { relationshipListeners.delete(listener); };
}
function relationshipChanged(partnerId: string | null, source: 'local' | 'remote' = 'local') {
  relationshipListeners.forEach(listener => listener(partnerId, source));
}

async function getToken() { return Platform.OS === 'web' ? AsyncStorage.getItem(TOKEN_KEY) : SecureStore.getItemAsync(TOKEN_KEY); }
async function setToken(token: string) { if (Platform.OS === 'web') await AsyncStorage.setItem(TOKEN_KEY, token); else await SecureStore.setItemAsync(TOKEN_KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }); }
async function removeToken() { if (Platform.OS === 'web') await AsyncStorage.removeItem(TOKEN_KEY); else await SecureStore.deleteItemAsync(TOKEN_KEY); }

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public payload?: Record<string, unknown>) { super(message); }
}

const pendingReads = new Map<string, Promise<unknown>>();
async function request<T>(path: string, init: RequestInit = {}, requiresAuth = true): Promise<T> {
  if ((init.method ?? 'GET').toUpperCase() !== 'GET') {
    pendingReads.clear();
    return performRequest<T>(path, init, requiresAuth);
  }
  const identity = requiresAuth ? await getToken() : 'public';
  const key = `${identity}:${path}`;
  const existing = pendingReads.get(key);
  if (existing) return existing as Promise<T>;
  const operation = performRequest<T>(path, init, requiresAuth);
  pendingReads.set(key, operation);
  try { return await operation; }
  finally { if (pendingReads.get(key) === operation) pendingReads.delete(key); }
}

async function performRequest<T>(path: string, init: RequestInit = {}, requiresAuth = true): Promise<T> {
  const token = requiresAuth ? await getToken() : null;
  for (const origin of [activeApiOrigin, ...API_ORIGINS.filter((candidate) => candidate !== activeApiOrigin)]) {
    let response: Response;
    const controller = new AbortController();
    const isHeavyUpload = path.endsWith('/videos') || path.endsWith('/video') || path.endsWith('/images') || path.endsWith('/image') || path.endsWith('/view') || path.startsWith('/creator/selfie') || path.startsWith('/creator/otp-photo');
    const isRemoteProd = origin.startsWith('https://');
    const timeout = setTimeout(() => controller.abort(), isHeavyUpload ? 45_000 : isRemoteProd ? 25_000 : 8000);
    try {
      response = await fetch(`${origin}/api/v1${path}`, {
        ...init,
        signal: controller.signal,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
      });
    } catch {
      continue;
    } finally {
      clearTimeout(timeout);
    }
    activeApiOrigin = origin;
    const payload = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(payload?.error ?? 'Bloom service is unavailable', response.status, payload?.code, payload ?? undefined);
    return payload as T;
  }
  throw new ApiError('Could not connect to Bloom. Check your network and try again.', 0);
}

export async function getCurrentUser() {
  const token = await getToken();
  if (!token) return null;
  try { return (await request<{ user: SessionUser }>('/me')).user; }
  catch (error) { if (error instanceof ApiError && error.status === 401) { await removeToken(); return null; } throw error; }
}
export async function updatePreferences(preferences: { theme?: 'light' | 'dark'; fontScale?: number }) {
  return (await request<{ user: SessionUser }>('/me/preferences', { method: 'PATCH', body: JSON.stringify(preferences) })).user;
}
export async function updateAppMode(mode: 'user' | 'creator') {
  return (await request<{ user: SessionUser }>('/me/mode', { method: 'PATCH', body: JSON.stringify({ mode }) })).user;
}
export async function updateProfile(profile: {
  age?: number;
  ageConfirmed?: true;
  name?: string;
  gender?: 'Man' | 'Woman' | 'Other';
  about?: string;
  interests?: string[];
  city?: string;
  area?: string;
  country?: string;
  countryCode?: string;
  originCountry?: string;
  originCountryCode?: string;
  language?: string;
  locationConsent?: boolean;
}) {
  return (await request<{ user: SessionUser }>('/me', { method: 'PATCH', body: JSON.stringify(profile) })).user;
}
export async function updateLocation(location: {
  latitude?: number | null;
  longitude?: number | null;
  city?: string;
  area?: string;
  country?: string;
  countryCode?: string;
  originCountry?: string;
  originCountryCode?: string;
  locationConsent?: boolean;
}, userId?: string) {
  return (await request<{ user: SessionUser }>('/me/location', { method: 'PATCH', body: JSON.stringify({ ...location, ...(userId ? { userId } : {}) }) })).user;
}

export async function getIceServers() {
  return (await request<{ iceServers: IceServerConfig[] }>('/rtc/ice-servers')).iceServers;
}

export async function createSession(gender: 'Man' | 'Woman') {
  const result = await request<{ token: string; user: SessionUser }>('/sessions', { method: 'POST', body: JSON.stringify({ termsAccepted: true, gender }) }, false);
  await setToken(result.token);
  return result.user;
}

const realtimeDisposers = new Set<() => void>();
export async function clearApiSession() {
  for (const dispose of [...realtimeDisposers]) dispose();
  pendingRealtimeEvents.length = 0;
  mailAttempts.clear(); sendingMails.clear();
  pendingReads.clear();
  realtimeListeners.clear(); sharedRealtime = null; realtimeConnected = false;
  await removeToken();
}
export async function deleteAnonymousProfile() {
  try {
    await request<null>('/me', { method: 'DELETE', body: JSON.stringify({ confirmation: 'RESET_ANONYMOUS_PROFILE' }) });
  } catch (error) {
    // A retry after a lost success response can find the account already removed.
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
  await clearApiSession();
  await savePushToken(null);
}
export async function getPeople() { return (await request<{ people: Partner[] }>('/people')).people; }
export async function getUserProfile(userId: string) { return (await request<{ profile: UserProfileDetail }>(`/users/${userId}/profile`)).profile; }
export async function getNearbyPeople(radiusKm?: number, gender: 'All' | 'Man' | 'Woman' = 'All') {
  const params = new URLSearchParams();
  if (radiusKm && radiusKm > 0) params.set('radiusKm', String(radiusKm));
  if (gender !== 'All') params.set('gender', gender);
  const qs = params.toString();
  return request<{
    viewerHasLocation: boolean;
    viewerPremium: boolean;
    viewerCity: string;
    viewerCountry: string;
    viewerFlag: string;
    people: Partner[];
  }>(`/people/nearby${qs ? `?${qs}` : ''}`);
}

export async function getDatingCards() {
  return request<{
    date: string;
    refreshesAt: string;
    totalToday: number;
    swipedToday: number;
    remaining: number;
    cards: Partner[];
  }>('/dating/cards');
}
export async function swipeDatingCard(targetId: string, action: 'like' | 'pass' | 'super') {
  return request<{ swiped: true; action: string; mutual: boolean }>(`/dating/cards/${targetId}/swipe`, { method: 'POST', body: JSON.stringify({ action }) });
}

export async function getFriends() { return (await request<{ friends: Partner[] }>('/friends')).friends; }
export async function getFriendRequests() { return request<{ incoming: Partner[]; outgoing: string[]; outgoingProfiles: Partner[] }>('/friend-requests'); }
export async function acceptFriendRequest(senderId: string) {
  const result = await request<{ friend: Partner }>(`/friend-requests/${senderId}/accept`, { method: 'POST' });
  relationshipChanged(senderId);
  return result;
}
export async function declineFriendRequest(senderId: string) {
  await request<null>(`/friend-requests/${senderId}`, { method: 'DELETE' });
  relationshipChanged(senderId);
  return null;
}
export function onFriendRequestCancelled(listener: (receiverId: string) => void) {
  friendRequestCancelListeners.add(listener);
  return () => { friendRequestCancelListeners.delete(listener); };
}
export function onFriendshipChanged(listener: (partnerId: string) => void) {
  friendshipChangeListeners.add(listener);
  return () => { friendshipChangeListeners.delete(listener); };
}
export async function cancelFriendRequest(receiverId: string) {
  await request<null>(`/friends/${receiverId}`, { method: 'DELETE' });
  friendRequestCancelListeners.forEach((listener) => listener(receiverId));
  relationshipChanged(receiverId);
}
export async function getConversations() { return (await request<{ conversations: ConversationSummary[] }>('/conversations')).conversations; }

export async function createMatch(preference: MatchPreference, mode: ChatMode = 'Text') {
  return request<{ waiting: true } | { conversationId: string; createdAt: string; callUnlocks: CallUnlocks; partner: Partner; user: SessionUser }>('/matches', { method: 'POST', body: JSON.stringify({ preference, mode }) });
}
export async function leaveMatchQueue() { return request<null>('/matches/waiting', { method: 'DELETE' }); }
export async function endMatch(conversationId: string) { return request<null>(`/matches/${conversationId}/end`, { method: 'POST' }); }
export async function getMatchHistory() {
  return request<{ totalMatches: number; history: MatchHistoryItem[] }>('/matches/history');
}

// Block & Unblock
export async function getBlockedUsers() { return (await request<{ blocked: BlockedPartner[] }>('/blocks')).blocked; }
export async function blockUser(partnerId: string) { return request<null>(`/blocks/${partnerId}`, { method: 'POST' }); }
export async function unblockUser(partnerId: string) { return request<null>(`/blocks/${partnerId}`, { method: 'DELETE' }); }

// General & Creator Mailboxes
export async function getMail(mailId: string) { return request<{ mail: MailItem }>(`/mail/${encodeURIComponent(mailId)}`); }
export async function getMails(mailbox: MailboxType = 'general', folder: 'inbox' | 'sent' = 'inbox') {
  return request<{
    mailbox: MailboxType;
    folder: 'inbox' | 'sent';
    mails: MailItem[];
    unreadGeneral: number;
    unreadCreator: number;
    isCreator: boolean;
  }>(`/mail?mailbox=${mailbox}&folder=${folder}`);
}
export async function sendMail(recipientId: string, body: string, subject = '', mailboxType: MailboxType = 'general') {
  if (mailWords(subject, body) > MAIL_WORD_LIMIT) throw new Error('Mail must be 200 words or fewer, including the subject.');
  const payload = { recipientId, subject: subject.trim(), body: body.trim(), mailboxType };
  const key = JSON.stringify(payload);
  if (sendingMails.has(key)) return null;
  sendingMails.add(key);
  try {
    const user = await getCurrentUser();
    if (!user) throw new Error('Please reopen your session.');
    const draftKey = `${user.id}:${key}`;
    const quote = await getMailQuote(recipientId);
    // A previous uncertain attempt keeps its original request ID so retry cannot charge twice.
    let attempt = mailAttempts.get(draftKey);
    if (!attempt) {
      if (quote.balance < quote.cost) throw new Error('You need 10 Coins to send another mail to this user.');
      if (quote.cost) {
        const approved = await new Promise<boolean>(resolve => Alert.alert('Send mail for 10 Coins?', 'Sending this mail will deduct 10 Coins from your wallet.', [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Send · 10 Coins', onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) }));
        if (!approved) return null;
      }
      attempt = { clientRequestId: `mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`, expectedCost: quote.cost };
      mailAttempts.set(draftKey, attempt);
    }
    try {
      const result = await request<{ mail: MailItem | null; mailId: string; chargedCoins: number; duplicate: boolean }>('/mail', { method: 'POST', body: JSON.stringify({ ...payload, ...attempt }) });
      mailAttempts.delete(draftKey);
      return result;
    } catch (error) {
      if (error instanceof ApiError && error.status > 0 && error.status < 500) mailAttempts.delete(draftKey);
      throw error;
    }
  } finally { sendingMails.delete(key); }
}
export type MailQuote = { cost: number; balance: number; wordLimit: number; firstMailFree: boolean };
export async function getMailQuote(recipientId: string) { return request<MailQuote>(`/mail/quote/${encodeURIComponent(recipientId)}`); }
const mailAttempts = new Map<string, { clientRequestId: string; expectedCost: number }>();
const sendingMails = new Set<string>();
export async function markMailRead(mailId: string) { return request<{ readAt: string }>(`/mail/${mailId}/read`, { method: 'PATCH' }); }
export async function deleteMail(mailId: string) { return request<null>(`/mail/${mailId}`, { method: 'DELETE' }); }

// Notifications
export async function getNotifications() { return request<{ unreadCount: number; notifications: NotificationItem[] }>('/notifications'); }
export async function markAllNotificationsRead() { return request<null>('/notifications/read-all', { method: 'PATCH' }); }
export async function markNotificationRead(notificationId: string) { return request<{ readAt: string }>(`/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' }); }

export type AdStatus = { enabled: boolean; premium: boolean; frequency: number; completedSinceAd: number; due: boolean; ticketId: string | null; androidUnitId: string; iosUnitId: string };
export type AdCheckpoint = 'terms' | 'gender' | 'launch' | 'start_chat' | 'resume' | 'retry';
export async function getAdStatus() { return request<AdStatus>('/ads/status'); }
export async function checkAdsBeforeRegistration() {
  const status = await request<{ enabled: boolean }>('/ads/preflight/status', {}, false);
  if (!status.enabled) return true;
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const results = await Promise.allSettled(['display', 'video'].map((channel) => request<{ ok: boolean }>(`/ads/preflight/probe/${channel}/${nonce}`, {}, false)));
  return results.some((result) => result.status === 'fulfilled' && result.value.ok);
}
export async function checkAdDelivery(checkpoint: AdCheckpoint) {
  const status = await getAdStatus();
  if (!status.enabled || status.premium) return { allowed: true, outcome: status.premium ? 'premium' : 'disabled' };
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const probe = async (channel: 'display' | 'video') => {
    try { return { proof: (await request<{ proof: string }>(`/ads/probe/${channel}/${nonce}`)).proof, failure: 'none' as const }; }
    catch (error) { return { proof: undefined, failure: error instanceof ApiError && error.status === 0 ? 'network' as const : 'http' as const }; }
  };
  const [display, video] = await Promise.all([probe('display'), probe('video')]);
  return request<{ allowed: boolean; outcome: string }>('/ads/check', { method: 'POST', body: JSON.stringify({ nonce, displayProof: display.proof, videoProof: video.proof, displayFailure: display.failure, videoFailure: video.failure, checkpoint }) });
}
export async function startAdAttempt(ticketId: string) { return request<{ attemptId: string }>('/ads/attempts', { method: 'POST', body: JSON.stringify({ ticketId }) }); }
export async function finishAdAttempt(attemptId: string, result: 'failed' | 'impression', errorCode?: string) {
  return request<{ status: string; ad: AdStatus }>(`/ads/attempts/${attemptId}`, { method: 'PATCH', body: JSON.stringify({ result, errorCode }) });
}

export type CreatorOverview = {
  application: { id: string; status: 'selfie_required' | 'otp_required' | 'under_review' | 'approved' | 'rejected'; submittedAt: string | null; reviewerNote: string | null } | null;
  isCreator: boolean;
  verificationAvailable: boolean;
  wallet: CoinWalletStats;
  config: { coinName: string; rupeesPerCoin: number; minTopupRupees: number; minWithdrawalCoins: number; creatorSharePercent: number };
  packages: { coins: number; enabled: number; android_product_id: string; ios_product_id: string }[];
  transactions: CoinTransactionItem[];
  withdrawals: { id: string; coins: number; payoutPaise: number; commissionPaise: number; status: string; createdAt: string; note: string | null }[];
  vouchers: CoinVoucherItem[];
  sandboxEnabled: boolean;
};
export async function getCreatorOverview() { return request<CreatorOverview>('/creator/overview'); }
export async function applyCreator() { return request('/creator/apply', { method: 'POST', body: JSON.stringify({ biometricConsent: true }) }); }
export async function submitCreatorSelfie(image: string) { return request('/creator/selfie', { method: 'POST', body: JSON.stringify({ image }) }); }
export async function generateCreatorCode() { return request<{ code: string; expiresAt: string }>('/creator/otp', { method: 'POST' }); }
export async function submitCreatorCodePhoto(image: string) { return request('/creator/otp-photo', { method: 'POST', body: JSON.stringify({ image }) }); }
export async function transferCoins(recipientBloomId: string, amount: number, clientRequestId: string, note = '') {
  return request<{ wallet: CoinWalletStats; recipientWallet: CoinWalletStats; transferId: string; duplicate: boolean }>('/creator/coins/transfer', { method: 'POST', body: JSON.stringify({ recipientBloomId, amount, clientRequestId, note }) });
}
export async function requestCreatorWithdrawal(coins: number, clientRequestId: string) { return request('/creator/withdrawals', { method: 'POST', body: JSON.stringify({ coins, clientRequestId }) }); }

// Unified Coins, Vouchers & Trading
export type CoinWalletOverview = {
  isCreator: boolean;
  wallet: CoinWalletStats;
  config: { coinName: string; rupeesPerCoin: number; minTopupRupees: number; minWithdrawalCoins: number; creatorSharePercent: number };
  packages: { coins: number; enabled: number; android_product_id: string; ios_product_id: string }[];
  transactions: CoinTransactionItem[];
  vouchers: CoinVoucherItem[];
  orders: { id: string; platform: string; packageCoins: number; amountRupees: number; status: string; createdAt: string; creditedAt: string | null }[];
  sandboxEnabled: boolean;
};
export async function getCoinWallet() { return request<CoinWalletOverview>('/coins/wallet'); }
export async function sendCoins(payload: { recipientId?: string; recipientBloomId?: string; amount: number; clientRequestId: string; note?: string; conversationId?: string }) {
  return request<{ wallet: CoinWalletStats; recipientWallet: CoinWalletStats; transferId: string; duplicate: boolean }>('/coins/send', { method: 'POST', body: JSON.stringify(payload) });
}
export async function createCoinVoucher(coins: number, note = '') {
  return request<{ voucher: { code: string; coins: number; amountRupees: number; status: string; note: string }; wallet: CoinWalletStats }>('/coins/vouchers/create', { method: 'POST', body: JSON.stringify({ coins, note }) });
}
export async function redeemCoinVoucher(code: string) {
  return request<{ redeemed: true; code: string; coins: number; amountRupees: number; wallet: CoinWalletStats }>('/coins/vouchers/redeem', { method: 'POST', body: JSON.stringify({ code }) });
}
export async function cancelCoinVoucher(code: string) {
  return request<{ cancelled: true; wallet: CoinWalletStats }>(`/coins/vouchers/${encodeURIComponent(code)}/cancel`, { method: 'POST' });
}
export async function purchaseCoinsSandbox(coins: number, paymentMethod: 'upi' | 'card' | 'play_store' | 'apple_pay' = 'upi') {
  return request<{ orderId: string; coins: number; amountRupees: number; status: string; wallet: CoinWalletStats }>('/coins/orders/sandbox-purchase', { method: 'POST', body: JSON.stringify({ coins, paymentMethod }) });
}
export async function unlockDirectCall(mode: 'Voice' | 'Video') {
  return request<{ unlocked: boolean; mode: 'Voice' | 'Video'; coinsSpent: number; via: 'premium' | 'coins'; expiresAt?: string; wallet: CoinWalletStats }>('/coins/unlock-direct-call', { method: 'POST', body: JSON.stringify({ mode }) });
}

export async function openConversation(partnerId: string) {
  return request<{ conversationId: string; createdAt: string; callUnlocks: CallUnlocks; partner: Partner }>('/conversations', { method: 'POST', body: JSON.stringify({ partnerId }) });
}
export async function markConversationRead(conversationId: string) {
  return request<{ read: true }>(`/conversations/${conversationId}/read`, { method: 'POST' });
}

export async function getMessages(conversationId: string) {
  return (await request<{ messages: ChatMessage[]; conversationCreatedAt: string; callUnlocks: CallUnlocks }>(`/conversations/${conversationId}/messages`)).messages;
}
export async function getConversationDetails(conversationId: string) {
  return request<{ messages: ChatMessage[]; conversationCreatedAt: string; callUnlocks: CallUnlocks }>(`/conversations/${conversationId}/messages`);
}

export async function sendMessage(conversationId: string, type: ChatMessage['type'], text: string, metadata: Record<string, unknown> = {}, oneView = false) {
  return (await request<{ message: ChatMessage }>(`/conversations/${conversationId}/messages`, { method: 'POST', body: JSON.stringify({ type, text, metadata, oneView }) })).message;
}
export async function viewOneViewMessage(conversationId: string, messageId: string) {
  return request<{ text: string; metadata: Record<string, unknown>; image: string | null; video?: string | null }>(`/conversations/${conversationId}/messages/${messageId}/view`, { method: 'POST' });
}
export async function sendVideo(conversationId: string, video: string, oneView = false) {
  return (await request<{ message: ChatMessage }>(`/conversations/${conversationId}/videos`, { method: 'POST', body: JSON.stringify({ video, oneView }) })).message;
}
export async function getVideo(conversationId: string, messageId: string) {
  return request<{ video: string }>(`/conversations/${conversationId}/messages/${messageId}/video`);
}
export async function sendImage(conversationId: string, image: string, oneView = false) {
  return (await request<{ message: ChatMessage }>(`/conversations/${conversationId}/images`, { method: 'POST', body: JSON.stringify({ image, oneView }) })).message;
}
export async function getImage(conversationId: string, messageId: string) {
  return (await request<{ image: string }>(`/conversations/${conversationId}/messages/${messageId}/image`)).image;
}

export async function addFriend(partnerId: string) {
  const result = await request<{ friend: Partner; status: 'pending' | 'friends' }>(`/friends/${partnerId}`, { method: 'POST' });
  relationshipChanged(partnerId);
  return result;
}
export async function unfriendUser(partnerId: string) {
  const result = await request<null>(`/friends/${partnerId}`, { method: 'DELETE' });
  friendshipChangeListeners.forEach((listener) => listener(partnerId));
  relationshipChanged(partnerId);
  return result;
}
export async function getLikes() {
  return request<{ sent: import('../types/chat').LikedPerson[]; received: import('../types/chat').LikedPerson[]; mutual: import('../types/chat').LikedPerson[] }>('/likes');
}
export async function likeUser(partnerId: string, kind: 'like' | 'super') { return request<{ liked: boolean; mutual: boolean }>(`/likes/${partnerId}`, { method: 'POST', body: JSON.stringify({ kind }) }); }
export async function unlikeUser(partnerId: string) { return request<null>(`/likes/${partnerId}`, { method: 'DELETE' }); }
export async function getMyReviews() {
  return request<{ reviews: import('../types/chat').ReviewItem[] }>('/reviews/me');
}
export async function submitReview(rating: number, category: string, comment: string) {
  return request<{ review: import('../types/chat').ReviewItem }>('/reviews', {
    method: 'POST',
    body: JSON.stringify({ rating, category, comment }),
  });
}
export async function transferPoints(recipientId: string, amount: number) { return (await request<{ user: SessionUser }>('/points/transfer', { method: 'POST', body: JSON.stringify({ recipientId, amount }) })).user; }
export async function reportUser(reportedId: string, conversationId: string | undefined, reason: string, options?: { category?: string; details?: string; alsoBlock?: boolean }) {
  return request<{ reported: true; reportId: string; blocked: boolean }>('/reports', {
    method: 'POST',
    body: JSON.stringify({
      reportedId,
      ...(conversationId ? { conversationId } : {}),
      category: options?.category ?? reason,
      reason,
      details: options?.details ?? '',
      alsoBlock: options?.alsoBlock ?? false,
    }),
  });
}

const realtimeListeners = new Set<(event: any) => void>();
let sharedRealtime: (() => void) | null = null;
let realtimeConnected = false;
export function connectRealtime(onEvent: (event: any) => void) {
  realtimeListeners.add(onEvent);
  if (!sharedRealtime) sharedRealtime = openRealtime(event => {
    if (event.type === 'connected') realtimeConnected = true;
    if (event.type === 'disconnected' || event.type === 'session.invalid') realtimeConnected = false;
    for (const listener of realtimeListeners) { try { listener(event); } catch { /* One subscriber cannot stop other screens. */ } }
  });
  else if (realtimeConnected) void Promise.resolve().then(() => { if (realtimeListeners.has(onEvent)) onEvent({ type: 'connected' }); });
  return () => {
    realtimeListeners.delete(onEvent);
    if (!realtimeListeners.size) { sharedRealtime?.(); sharedRealtime = null; realtimeConnected = false; }
  };
}

function openRealtime(onEvent: (event: any) => void) {
  let socket: WebSocket | null = null;
  let disposed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let connecting = false;
  const connect = async () => {
    if (disposed || connecting || (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === 0))) return;
    connecting = true;
    const token = await getToken();
    if (!token || disposed) { connecting = false; return; }
    const wsOrigin = activeApiOrigin.replace(/^http/, 'ws');
    socket = new WebSocket(`${wsOrigin}/ws?token=${encodeURIComponent(token)}`);
    socket.onopen = () => {
      connecting = false;
      realtimeSockets.add(socket!);
      while (pendingRealtimeEvents.length && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(pendingRealtimeEvents.shift()));
    };
    socket.onmessage = (event) => {
      if (disposed) return;
      try {
        const message = JSON.parse(event.data);
        if (['friend.added', 'friend.requested', 'friend.request.declined', 'friend.data.changed', 'connected'].includes(message.type)) {
          relationshipChanged(message.fromUserId ?? message.partnerId ?? message.friend?.id ?? null, 'remote');
        }
        onEvent(message);
      } catch { /* ignore malformed server event */ }
    };
    socket.onclose = (event) => {
      connecting = false;
      realtimeSockets.delete(socket!);
      socket = null;
      if (disposed) return;
      onEvent({ type: event.code === 4001 ? 'session.invalid' : 'disconnected' });
      if (event.code !== 4001) reconnectTimer = setTimeout(() => { void connect(); }, 2000);
    };
    socket.onerror = () => { socket?.close(); };
  };
  void connect();
  const foreground = AppState?.addEventListener('change', state => { if (state === 'active') { void connect(); onEvent({ type: 'app.active' }); } });
  const dispose = () => { disposed = true; foreground?.remove(); if (reconnectTimer) clearTimeout(reconnectTimer); if (socket) realtimeSockets.delete(socket); socket?.close(); realtimeDisposers.delete(dispose); };
  realtimeDisposers.add(dispose);
  return dispose;
}

export function sendRealtime(event: unknown) {
  const socket = [...realtimeSockets].find((connection) => connection.readyState === WebSocket.OPEN);
  if (socket) socket.send(JSON.stringify(event));
  else if (realtimeDisposers.size) pendingRealtimeEvents.push(event);
}

export async function updatePicture(picture: string, onProgress: (percent: number) => void): Promise<SessionUser> {
  const token = await getToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PATCH', `${activeApiOrigin}/api/v1/me/picture`);
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.timeout = 45000;
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => {
      try {
        const payload = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300) reject(new Error(payload.error || 'Upload failed'));
        else resolve(payload.user);
      } catch { reject(new Error('Invalid upload response')); }
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Please retry.'));
    xhr.send(JSON.stringify({ picture }));
  });
}
