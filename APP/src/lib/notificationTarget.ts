export type NotificationTarget = { screen: 'requests' | 'chats' | 'liked' | 'mailbox' | 'creator_mailbox' | 'wallet' | 'creator' | 'notifications' | 'conversation'; conversationId?: string; callId?: string; mailId?: string; notificationId?: string };

export function notificationTarget(data: Record<string, unknown>, userId: string): NotificationTarget | null {
  // Notifications left by a previous anonymous profile are not actionable.
  if (data.userId !== userId || typeof data.kind !== 'string') return null;
  const target = destination(data);
  const notificationId = typeof data.notificationId === 'string' ? data.notificationId : data.id;
  return typeof notificationId === 'string' && notificationId.length > 0 && notificationId.length <= 150 ? { ...target, notificationId } : target;
}

function destination(data: Record<string, unknown>): NotificationTarget {
  const reference = typeof data.referenceId === 'string' && data.referenceId.length > 0 && data.referenceId.length <= 150 ? data.referenceId : undefined;
  const conversationId = typeof data.conversationId === 'string' && data.conversationId.length > 0 && data.conversationId.length <= 150 ? data.conversationId : reference;
  switch (data.kind) {
    case 'friend_request': return { screen: 'requests' };
    case 'friend_accepted': return { screen: 'chats' };
    case 'dating_like': case 'dating_mutual': return { screen: 'liked' };
    case 'general_mail': return { screen: 'mailbox', ...(reference ? { mailId: reference } : {}) };
    case 'creator_mail': return { screen: 'creator_mailbox', ...(reference ? { mailId: reference } : {}) };
    case 'coins_received': case 'points_received': case 'purchase_confirmed': case 'withdrawal_update': return { screen: 'wallet' };
    case 'creator_update': return { screen: 'creator' };
    case 'chat_message': case 'incoming_call':
      return conversationId
        ? { screen: 'conversation', conversationId, ...(typeof data.callId === 'string' ? { callId: data.callId } : {}) }
        : { screen: 'chats' };
    default: return { screen: 'notifications' };
  }
}
