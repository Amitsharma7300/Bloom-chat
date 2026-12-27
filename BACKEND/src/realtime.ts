import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { CHAT_LIFETIME_MS, db, deleteExpiredChats, id, now } from './database.js';
import { userFromToken } from './auth.js';
import { createNotification, isPremium, type UserRow } from './domain.js';
import { liveEvents } from './liveEvents.js';

export const AUDIO_CALL_UNLOCK_SECONDS = 60; // 1 minute
export const VIDEO_CALL_UNLOCK_SECONDS = 120; // 2 minutes

export function hasActiveCoinCallUnlock(userId: string | undefined, mode: 'Voice' | 'Video'): boolean {
  if (!userId) return false;
  const row = db.prepare(
    mode === 'Voice'
      ? "SELECT 1 FROM direct_call_unlocks WHERE user_id = ? AND mode IN ('Voice', 'Video') AND expires_at > ? LIMIT 1"
      : "SELECT 1 FROM direct_call_unlocks WHERE user_id = ? AND mode = 'Video' AND expires_at > ? LIMIT 1"
  ).get(userId, now());
  return Boolean(row);
}

export function callUnlockStatus(conversationCreatedAt: string, premiumUser = false, userId?: string) {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Date.parse(conversationCreatedAt)) / 1000));
  const voiceCoinUnlock = hasActiveCoinCallUnlock(userId, 'Voice');
  const videoCoinUnlock = hasActiveCoinCallUnlock(userId, 'Video');
  const audioBypass = premiumUser || voiceCoinUnlock;
  const videoBypass = premiumUser || videoCoinUnlock;
  const audioRemainingSeconds = audioBypass ? 0 : Math.max(0, AUDIO_CALL_UNLOCK_SECONDS - elapsedSeconds);
  const videoRemainingSeconds = videoBypass ? 0 : Math.max(0, VIDEO_CALL_UNLOCK_SECONDS - elapsedSeconds);
  return {
    audioAfterSeconds: AUDIO_CALL_UNLOCK_SECONDS,
    videoAfterSeconds: VIDEO_CALL_UNLOCK_SECONDS,
    elapsedSeconds,
    audioRemainingSeconds,
    videoRemainingSeconds,
    audioUnlocked: audioBypass || audioRemainingSeconds === 0,
    videoUnlocked: videoBypass || videoRemainingSeconds === 0,
    premiumBypass: premiumUser,
  };
}

// Video permission is scoped to a call, including Premium-initiated incoming calls.
const videoGrants = new Map<string, { callId: string; userA: string; userB: string }>();

function carriesVideo(payload?: Record<string, unknown>) {
  if (payload?.mode === 'Video') return true;
  const description = payload?.description as { sdp?: unknown } | undefined;
  if (typeof description?.sdp !== 'string') return false;
  return description.sdp.split(/(?=^m=)/m).some(section => /^m=video\s+(?!0(?:\s|$))/.test(section.trim()) && !/^a=inactive\s*$/m.test(section));
}

const clients = new Map<string, Set<WebSocket>>();
const activeMatches = new Map<string, string>();
const waitingMatches = new Map<string, { preference: 'Random' | 'Male' | 'Female'; since: number }>();

export function waitingUsers() { return [...waitingMatches.entries()]; }
export function queueMatch(userId: string, preference: 'Random' | 'Male' | 'Female') { waitingMatches.set(userId, { preference, since: Date.now() }); }
export function leaveMatchQueue(userId: string) { waitingMatches.delete(userId); }

export function isMatching(userId: string) { return activeMatches.has(userId); }
export function matchingConversation(userId: string) { return activeMatches.get(userId); }
export function reserveMatch(userA: string, userB: string, conversationId: string) {
  leaveMatchQueue(userA);
  leaveMatchQueue(userB);
  activeMatches.set(userA, conversationId);
  activeMatches.set(userB, conversationId);
}
export function releaseMatch(conversationId: string) {
  videoGrants.delete(conversationId);
  for (const [userId, activeId] of activeMatches) if (activeId === conversationId) activeMatches.delete(userId);
}

export function expireChats() {
  for (const conversation of deleteExpiredChats()) {
    releaseMatch(conversation.id);
    publishToUser(conversation.user_a, { type: 'conversation.expired', conversationId: conversation.id, at: now() });
    publishToUser(conversation.user_b, { type: 'conversation.expired', conversationId: conversation.id, at: now() });
  }
}

function addClient(userId: string, socket: WebSocket) {
  const firstConnection = !clients.has(userId);
  const sockets = clients.get(userId) ?? new Set<WebSocket>();
  sockets.add(socket);
  clients.set(userId, sockets);
  if (firstConnection) publishDirectoryChanged();
  socket.on('close', () => {
    sockets.delete(socket);
    if (!sockets.size) {
      clients.delete(userId);
      publishDirectoryChanged();
      for (const [key, grant] of videoGrants) if (grant.userA === userId || grant.userB === userId) videoGrants.delete(key);
      leaveMatchQueue(userId);
      const conversationId = activeMatches.get(userId);
      if (conversationId) {
        releaseMatch(conversationId);
        const endedAt = now();
        db.prepare('UPDATE conversations SET ended_at = ? WHERE id = ? AND ended_at IS NULL').run(endedAt, conversationId);
        db.prepare('UPDATE match_history SET ended_at = ? WHERE conversation_id = ? AND ended_at IS NULL').run(endedAt, conversationId);
        const conversation = db.prepare('SELECT user_a, user_b FROM conversations WHERE id = ?').get(conversationId) as { user_a: string; user_b: string } | undefined;
        if (conversation) publishToUser(conversation.user_a === userId ? conversation.user_b : conversation.user_a, { type: 'match.ended', conversationId, at: endedAt });
      }
    }
  });
}

export function publishToUser(userId: string, event: unknown) {
  const payload = JSON.stringify(event);
  for (const socket of clients.get(userId) ?? []) {
    if (socket.readyState === WebSocket.OPEN) socket.send(payload);
  }
}

export function publishDirectoryChanged(deletedUserId?: string) {
  const event = deletedUserId ? { type: 'user.deleted', userId: deletedUserId, at: now() } : { type: 'directory.changed', at: now() };
  for (const userId of clients.keys()) publishToUser(userId, event);
}

export function isUserOnline(userId: string) {
  return (clients.get(userId)?.size ?? 0) > 0;
}

export function disconnectDeletedUser(userId: string) {
  leaveMatchQueue(userId);
  const conversationId = activeMatches.get(userId);
  if (conversationId) releaseMatch(conversationId);
  for (const [key, grant] of videoGrants) if (grant.userA === userId || grant.userB === userId) videoGrants.delete(key);
  for (const socket of clients.get(userId) ?? []) socket.close(4001, 'Profile reset');
  clients.delete(userId);
}

function conversationForUser(conversationId: string, userId: string) {
  return db.prepare('SELECT * FROM conversations WHERE id = ? AND ended_at IS NULL AND created_at > ? AND (user_a = ? OR user_b = ?)').get(conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), userId, userId) as { id: string; user_a: string; user_b: string; created_at: string } | undefined;
}

export function attachRealtime(server: Server) {
  const websocketServer = new WebSocketServer({ server, path: '/ws', maxPayload: 32_768 });
  const refresh = (userId: string) => publishToUser(userId, { type: 'data.changed', at: now() });
  liveEvents.on('user.changed', refresh);
  websocketServer.on('close', () => liveEvents.off('user.changed', refresh));
  websocketServer.on('connection', (socket, request) => {
    const url = new URL(request.url ?? '/ws', 'http://localhost');
    const user = userFromToken(url.searchParams.get('token'));
    if (!user) return socket.close(4001, 'Unauthorized');
    let alive = true;
    socket.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => { if (!alive) socket.terminate(); else { alive = false; socket.ping(); } }, 30_000);
    heartbeat.unref();
    socket.on('close', () => clearInterval(heartbeat));
    addClient(user.id, socket);
    socket.send(JSON.stringify({ type: 'connected', userId: user.id, at: now() }));

    socket.on('message', (raw) => {
      if (!userFromToken(url.searchParams.get('token'))) return socket.close(4001, 'Unauthorized');
      try {
        const event = JSON.parse(raw.toString()) as { type?: string; conversationId?: string; targetUserId?: string; payload?: Record<string, unknown> };
        const isCallEvent = ['call.invite', 'call.accepted', 'call.offer', 'call.answer', 'call.ice', 'call.end', 'call.declined', 'call.busy', 'call.media'].includes(event.type ?? '');
        const isTypingEvent = event.type === 'typing.start' || event.type === 'typing.stop';
        if ((!isCallEvent && !isTypingEvent) || !event.conversationId || !event.targetUserId) return;
        const conversation = conversationForUser(event.conversationId, user.id);
        if (!conversation || ![conversation.user_a, conversation.user_b].includes(event.targetUserId)) return;
        if (event.targetUserId === user.id || db.prepare('SELECT 1 FROM blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)').get(user.id, event.targetUserId, event.targetUserId, user.id)) return;

        // Enforce independent 1-minute audio and 2-minute video unlocks on invitations and renegotiations.
        // Active Premium subscribers can initiate audio and video calls immediately without waiting.
        const enforceCallWait = process.env.NODE_ENV !== 'test' || process.env.ENFORCE_CALL_WAIT === 'true';
        const callId = typeof event.payload?.callId === 'string' ? event.payload.callId : '';
        if (event.type === 'call.media') {
          if (!callId || callId.length > 150 || typeof event.payload?.cameraEnabled !== 'boolean') return;
          publishToUser(event.targetUserId, { type: 'call.media', conversationId: conversation.id, fromUserId: user.id,
            payload: { callId, cameraEnabled: event.payload.cameraEnabled, requestState: event.payload.requestState === true }, at: now() });
          return;
        }
        const mediaEvent = event.type === 'call.offer' || event.type === 'call.answer';
        const video = carriesVideo(event.payload);
        const grant = videoGrants.get(conversation.id);
        const grantedVideo = mediaEvent && grant?.callId === callId;
        if ((event.type === 'call.invite' || (mediaEvent && video && !grantedVideo)) && enforceCallWait) {
          const freshCaller = (db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow | undefined) ?? user;
          const callerIsPremium = isPremium(freshCaller);
          const unlocks = callUnlockStatus(conversation.created_at, callerIsPremium, user.id);
          const mode = video ? 'Video' : 'Voice';
          if (mode === 'Video' && !unlocks.videoUnlocked) {
            socket.send(JSON.stringify({
              type: 'call.locked',
              conversationId: event.conversationId,
              mode: 'Video',
              callId,
              action: mediaEvent ? 'renegotiation' : 'invite',
              remainingSeconds: unlocks.videoRemainingSeconds,
              premiumRequiredForImmediate: true,
              error: `Video calls unlock after 2 minutes of chatting (${unlocks.videoRemainingSeconds}s left), or upgrade to Premium to call immediately.`,
              at: now(),
            }));
            return;
          }
          if (mode === 'Voice' && !unlocks.audioUnlocked) {
            socket.send(JSON.stringify({
              type: 'call.locked',
              conversationId: event.conversationId,
              mode: 'Voice',
              callId,
              action: mediaEvent ? 'renegotiation' : 'invite',
              remainingSeconds: unlocks.audioRemainingSeconds,
              premiumRequiredForImmediate: true,
              error: `Audio calls unlock after 1 minute of chatting (${unlocks.audioRemainingSeconds}s left), or upgrade to Premium to call immediately.`,
              at: now(),
            }));
            return;
          }
        }

        if (event.type === 'call.invite') videoGrants.delete(conversation.id);
        if ((event.type === 'call.invite' || mediaEvent) && video && callId) videoGrants.set(conversation.id, { callId, userA: conversation.user_a, userB: conversation.user_b });
        if (['call.end', 'call.declined', 'call.busy'].includes(event.type ?? '') && grant?.callId === callId) videoGrants.delete(conversation.id);

        if (event.type === 'call.invite' && callId && callId.length <= 150) {
          const previous = db.prepare('SELECT call_id FROM call_invitations WHERE conversation_id=? AND expires_at>?').get(conversation.id, Date.now()) as { call_id: string } | undefined;
          if (previous?.call_id !== callId) {
            const mode = video ? 'Video' : 'Voice';
            db.prepare(`INSERT INTO call_invitations (conversation_id,call_id,sender_id,recipient_id,mode,expires_at) VALUES (?,?,?,?,?,?)
              ON CONFLICT(conversation_id) DO UPDATE SET call_id=excluded.call_id,sender_id=excluded.sender_id,recipient_id=excluded.recipient_id,mode=excluded.mode,expires_at=excluded.expires_at`)
              .run(conversation.id, callId, user.id, event.targetUserId, mode, Date.now() + 35_000);
            createNotification(event.targetUserId, 'incoming_call', `Incoming ${mode.toLowerCase()} call`, `${user.name} is calling you.`, user.id, conversation.id, { conversationId: conversation.id, callId, mode }, 35);
          }
        }
        if (['call.accepted', 'call.end', 'call.declined', 'call.busy'].includes(event.type ?? '')) {
          db.prepare('DELETE FROM call_invitations WHERE conversation_id=? AND call_id=?').run(conversation.id, callId);
        }

        publishToUser(event.targetUserId, { type: event.type, conversationId: event.conversationId, fromUserId: user.id, payload: event.payload, at: now() });
      } catch {
        socket.send(JSON.stringify({ type: 'error', error: 'Invalid realtime event' }));
      }
    });
  });
  return websocketServer;
}

export function createMessage(conversationId: string, sender: UserRow, type: 'text' | 'image' | 'video' | 'location' | 'points' | 'call', text: string, metadata: object = {}, oneView = false, media?: { mime: string; bytes: Buffer }) {
  const conversation = conversationForUser(conversationId, sender.id);
  if (!conversation) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });
  const message = { id: id('msg'), conversationId, senderId: sender.id, type, text: oneView ? '' : text, metadata: oneView ? {} : metadata, oneView, viewedAt: null, createdAt: now() };
  db.transaction(() => {
    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, type, text, metadata, created_at, one_view) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(message.id, conversationId, sender.id, type, message.text, JSON.stringify(message.metadata), message.createdAt, Number(oneView));
    if (oneView) db.prepare('INSERT INTO one_view_payloads (message_id, text, metadata) VALUES (?, ?, ?)').run(message.id, text, JSON.stringify(metadata));
    if (media) db.prepare('INSERT INTO message_media (message_id, mime, bytes) VALUES (?, ?, ?)').run(message.id, media.mime, media.bytes);
  })();
  const recipientId = conversation.user_a === sender.id ? conversation.user_b : conversation.user_a;
  publishToUser(recipientId, { type: 'message.created', message });
  publishToUser(sender.id, { type: 'message.created', message });
  if (type !== 'call') createNotification(recipientId, 'chat_message', `New message from ${sender.name}`, oneView ? 'Sent you a private message.' : type === 'image' ? 'Sent you a photo.' : type === 'video' ? 'Sent you a video.' : 'Sent you a message.', sender.id, conversationId, { conversationId, messageId: message.id });
  return { message, recipientId };
}
