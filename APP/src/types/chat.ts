export type Gender = 'Woman' | 'Man' | 'Other';
export type ChatMode = 'Text' | 'Voice' | 'Video';

export interface Partner {
  id: string;
  name: string;
  avatar: string;
  country: string;
  countryCode?: string;
  city: string;
  flag: string;
  age: number;
  gender: Gender;
  language: string;
  level: number;
  verified: boolean;
  isCreator?: boolean;
  about: string;
  interests: string[];
  bloomId?: string;
  isDemo?: boolean;
  online?: boolean;
  locationConsent?: boolean;
  locationPrecision?: 'exact' | 'approximate';
  locationLabel?: string;
  exactArea?: string | null;
  distanceKm?: number | null;
  distanceLabel?: string;
  approxRadiusKm?: number;
  latitude?: number | null;
  longitude?: number | null;
  originCountry?: string;
  originCountryCode?: string;
  originFlag?: string;
}

export interface BlockedPartner extends Partner {
  blockedAt: string;
}

export interface UserProfileDetail extends Partner {
  isFriend: boolean;
  friendPending: boolean;
  friendIncoming: boolean;
  isBlocked: boolean;
  likedKind: 'like' | 'super' | null;
  coinsReceivedCount: number;
  totalCoinsReceived: number;
}

export interface SessionUser extends Partner {
  ageConfirmed?: boolean;
  pictureSelected?: boolean;
  nameConfirmed?: boolean;
  appMode?: 'user' | 'creator';
  bloomId: string;
  points: number;
  coins?: number;
  premium: boolean;
  premiumUntil: string | null;
  theme: 'light' | 'dark';
  fontScale: number;
  area?: string;
}

export interface CallUnlocks {
  audioAfterSeconds: number;
  videoAfterSeconds: number;
  elapsedSeconds: number;
  audioRemainingSeconds: number;
  videoRemainingSeconds: number;
  audioUnlocked: boolean;
  videoUnlocked: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  type: 'text' | 'image' | 'video' | 'location' | 'points' | 'call';
  text: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  oneView?: boolean;
  viewedAt?: string | null;
}

export interface ConversationSummary {
  id: string;
  createdAt?: string;
  callUnlocks?: CallUnlocks;
  partner: Partner;
  lastMessage: string | null;
  unreadCount?: number;
  updatedAt: string;
  endedAt: string | null;
}

export interface MatchHistoryItem {
  id: string;
  conversationId: string | null;
  partner: Partner;
  preference: string;
  mode: string;
  matchedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  isFriend: boolean;
  isBlocked: boolean;
}

export type MailboxType = 'general' | 'creator';

export interface MailItem {
  id: string;
  mailboxType: MailboxType;
  subject: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  sender: Partner;
  recipient: Partner;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  actorId: string | null;
  referenceId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface CoinWalletStats {
  purchasedCoins: number;
  earnedCoins: number;
  totalCoins: number;
  eligibleCoins: number;
  monetaryValueRupees: number;
  eligibleValueRupees: number;
  sentCount: number;
  receivedCount: number;
  totalTransactions: number;
  totalCoinsSent: number;
  totalCoinsReceived: number;
}

export interface CoinTransactionItem {
  id: string;
  type: string;
  purchasedDelta: number;
  earnedDelta: number;
  netCoins: number;
  relatedUserId: string | null;
  referenceId: string | null;
  note: string;
  monetaryPaise: number;
  createdAt: string;
  counterpartyName: string | null;
  counterpartyBloomId: string | null;
}

export interface CoinVoucherItem {
  code: string;
  coins: number;
  amountPaise: number;
  status: 'active' | 'redeemed' | 'cancelled';
  note: string;
  createdAt: string;
  redeemedAt: string | null;
  relation: 'created' | 'redeemed';
  redeemedByName: string | null;
}

export interface LikedPerson extends Partner {
  likeKind: 'like' | 'super';
  likedAt: string;
  mutual: boolean;
}

export interface ReviewItem {
  id: string;
  rating: number;
  category: string;
  comment: string;
  createdAt: string;
}
