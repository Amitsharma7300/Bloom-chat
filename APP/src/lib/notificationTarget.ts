export type NotificationTarget = { screen: 'requests' | 'chats' | 'liked' | 'mailbox' | 'creator_mailbox' | 'wallet' | 'creator' | 'notifications' | 'conversation'; conversationId?: string; callId?: string };

export function notificationTarget(data: Record<string, unknown>, userId: string): NotificationTarget | null {
  // Notifications left by a previous anonymous profile are not actionable.
  if (data.userId !== userId || typeof data.kind !== 'string') return null;
  switch (data.kind) {
    case 'friend_request': return { screen: 'requests' };
    case 'friend_accepted': return { screen: 'chats' };
    case 'dating_like': case 'dating_mutual': return { screen: 'liked' };
    case 'general_mail': return { screen: 'mailbox' };
    case 'creator_mail': return { screen: 'creator_mailbox' };
    case 'coins_received': case 'points_received': case 'purchase_confirmed': case 'withdrawal_update': return { screen: 'wallet' };
    case 'creator_update': return { screen: 'creator' };
    case 'chat_message': case 'incoming_call':
      return typeof data.conversationId === 'string' && data.conversationId.length <= 150
        ? { screen: 'conversation', conversationId: data.conversationId, ...(typeof data.callId === 'string' ? { callId: data.callId } : {}) }
        : { screen: 'chats' };
    default: return { screen: 'notifications' };
  }
}
