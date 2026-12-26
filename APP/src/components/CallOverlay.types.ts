import type { Gender, Partner } from '../types/chat';

export type CallMode = 'Voice' | 'Video';
export interface CallRequest { id: number; mode: CallMode; }
export interface IncomingCall { callId: string; mode: CallMode; }

export interface CallOverlayProps {
  conversationId: string;
  conversationStartedAtMs: number;
  premium: boolean;
  directCallUnlocked?: CallMode | null;
  currentUserId: string;
  currentUserAvatar?: string;
  currentUserGender?: Gender;
  partner: Partner;
  request: CallRequest | null;
  incoming?: IncomingCall | null;
  onClose: () => void;
  onReport?: () => void;
  onBlock?: () => void;
}
