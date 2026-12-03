import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { CHAT_LIFETIME_MS, db, deleteExpiredChats, id, now } from './database.js';
import { userFromToken } from './auth.js';
import { isPremium, type UserRow } from './domain.js';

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
  const sockets = clients.get(userId) ?? new Set<WebSocket>();
  sockets.add(socket);
  clients.set(userId, sockets);
  socket.on('close', () => {
    sockets.delete(socket);
    if (!sockets.size) {
      clients.delete(userId);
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

export function isUserOnline(userId: string) {
  return (clients.get(userId)?.size ?? 0) > 0;
}

function conversationForUser(conversationId: string, userId: string) {
  return db.prepare('SELECT * FROM conversations WHERE id = ? AND ended_at IS NULL AND created_at > ? AND (user_a = ? OR user_b = ?)').get(conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), userId, userId) as { id: string; user_a: string; user_b: string; created_at: string } | undefined;
}

export function attachRealtime(server: Server) {
  const websocketServer = new WebSocketServer({ server, path: '/ws', maxPayload: 32_768 });
  websocketServer.on('connection', (socket, request) => {
    const url = new URL(request.url ?? '/ws', 'http://localhost');
    const user = userFromToken(url.searchParams.get('token'));
    if (!user) return socket.close(4001, 'Unauthorized');
    addClient(user.id, socket);
    socket.send(JSON.stringify({ type: 'connected', userId: user.id, at: now() }));

    socket.on('message', (raw) => {
      try {
        const event = JSON.parse(raw.toString()) as { type?: string; conversationId?: string; targetUserId?: string; payload?: Record<string, unknown> };
        const isCallEvent = Boolean(event.type?.startsWith('call.'));
        const isTypingEvent = event.type === 'typing.start' || event.type === 'typing.stop';
        if ((!isCallEvent && !isTypingEvent) || !event.conversationId || !event.targetUserId) return;
        const conversation = conversationForUser(event.conversationId, user.id);
        if (!conversation || ![conversation.user_a, conversation.user_b].includes(event.targetUserId)) return;

        // Enforce 3-minute audio call and 5-minute video call unlock on call.invite for free users.
        // Active Premium subscribers can initiate audio and video calls immediately without waiting.
        const enforceCallWait = process.env.NODE_ENV !== 'test' || process.env.ENFORCE_CALL_WAIT === 'true';
        if (event.type === 'call.invite' && enforceCallWait) {
          const freshCaller = (db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow | undefined) ?? user;
          const callerIsPremium = isPremium(freshCaller);
          const unlocks = callUnlockStatus(conversation.created_at, callerIsPremium, user.id);
          const mode = event.payload?.mode === 'Video' ? 'Video' : 'Voice';
          if (mode === 'Video' && !unlocks.videoUnlocked) {
            socket.send(JSON.stringify({
              type: 'call.locked',
              conversationId: event.conversationId,
              mode: 'Video',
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
              remainingSeconds: unlocks.audioRemainingSeconds,
              premiumRequiredForImmediate: true,
              error: `Audio calls unlock after 1 minute of chatting (${unlocks.audioRemainingSeconds}s left), or upgrade to Premium to call immediately.`,
              at: now(),
            }));
            return;
          }
        }

        publishToUser(event.targetUserId, { type: event.type, conversationId: event.conversationId, fromUserId: user.id, payload: event.payload, at: now() });
      } catch {
        socket.send(JSON.stringify({ type: 'error', error: 'Invalid realtime event' }));
      }
    });
  });
  return websocketServer;
}

export function createMessage(conversationId: string, sender: UserRow, type: 'text' | 'image' | 'location' | 'points' | 'call', text: string, metadata: object = {}, oneView = false, media?: { mime: string; bytes: Buffer }) {
  const conversation = conversationForUser(conversationId, sender.id);
  if (!conversation) {
    const raw = db.prepare('SELECT user_a, user_b, ended_at FROM conversations WHERE id = ?').get(conversationId) as { user_a: string; user_b: string; ended_at: string | null } | undefined;
    if (raw && (raw.user_a === sender.id || raw.user_b === sender.id)) {
      const otherId = raw.user_a === sender.id ? raw.user_b : raw.user_a;
      const blocked = Boolean(db.prepare('SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)').get(sender.id, otherId, otherId, sender.id));
      if (blocked) throw Object.assign(new Error('Either the user has blocked you.'), { statusCode: 403 });
      throw Object.assign(new Error('The chat has been ended. User has left the chat.'), { statusCode: 404 });
    }
    throw Object.assign(new Error('The chat has been ended. User has left the chat.'), { statusCode: 404 });
  }
  const recipientId = conversation.user_a === sender.id ? conversation.user_b : conversation.user_a;
  const blocked = Boolean(db.prepare('SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)').get(sender.id, recipientId, recipientId, sender.id));
  if (blocked) throw Object.assign(new Error('Either the user has blocked you.'), { statusCode: 403 });
  const message = { id: id('msg'), conversationId, senderId: sender.id, type, text: oneView ? '' : text, metadata: oneView ? {} : metadata, oneView, viewedAt: null, createdAt: now() };
  db.transaction(() => {
    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, type, text, metadata, created_at, one_view) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(message.id, conversationId, sender.id, type, message.text, JSON.stringify(message.metadata), message.createdAt, Number(oneView));
    if (oneView) db.prepare('INSERT INTO one_view_payloads (message_id, text, metadata) VALUES (?, ?, ?)').run(message.id, text, JSON.stringify(metadata));
    if (media) db.prepare('INSERT INTO message_media (message_id, mime, bytes) VALUES (?, ?, ?)').run(message.id, media.mime, media.bytes);
  })();
  publishToUser(recipientId, { type: 'message.created', message });
  return { message, recipientId };
}
