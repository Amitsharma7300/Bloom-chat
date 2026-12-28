import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, userFromToken, type AuthenticatedRequest } from './auth.js';
import { CHAT_LIFETIME_MS, db, id, now, tokenHash } from './database.js';
import { createNotification, isApprovedCreator, isPremium, privateUser, publicUser, resolveCountryMeta, type UserRow } from './domain.js';
import { callUnlockStatus, createMessage, disconnectDeletedUser, expireChats, isMatching, isUserOnline, leaveMatchQueue, matchingConversation, publishDirectoryChanged, publishToUser, queueMatch, releaseMatch, reserveMatch, waitingUsers } from './realtime.js';
import { adAccessForMatch, advertisingApi, clearAdStateOnPremium, recordCompletedConversation } from './advertising.js';
import { coinBillingApi, coinsApi, creatorApi } from './creator.js';
import { mailQuote, mailWords, MAIL_WORD_LIMIT } from './mailPolicy.js';

export const api = Router();

api.use((request, response, next) => {
  response.setHeader('Cache-Control', 'private, no-store');
  if (!['POST', 'PATCH', 'DELETE', 'PUT'].includes(request.method)) return next();
  const actor = userFromToken(request.header('authorization')?.replace(/^Bearer\s+/i, '') ?? null);
  const pathname = request.path;
  response.on('finish', () => {
    if (response.statusCode >= 400) return;
    const conversationChange = /^\/conversations\/([^/]+)\/(?:messages|images|videos|read)(?:\/.*)?$/.exec(pathname);
    if (actor) publishToUser(actor.id, conversationChange ? { type: 'conversation.changed', conversationId: conversationChange[1], at: now() } : { type: 'data.changed', at: now() });
    if (pathname === '/me' && request.method === 'DELETE' && actor) publishDirectoryChanged(actor.id);
    else if (pathname === '/sessions' || /^\/(me(?:\/(?:location|picture|age|mode))?|matches(?:\/.*)?|friends(?:\/.*)?|friend-requests(?:\/.*)?|blocks(?:\/.*)?|reports)$/.test(pathname)) publishDirectoryChanged();
  });
  next();
});

const REPORT_CATEGORIES = [
  'Sexual Harassment',
  'Pretending to Be Someone Else (Impersonation)',
  'Underage User / Age Violation',
  'Fake Profile',
  'Inappropriate or Offensive Content',
  'Bullying or Harassment',
  'Spam or Scam',
  'Other',
] as const;

const AVATAR_COUNTS = { Man: 14, Woman: 10, Other: 1 } as const;

const sessionSchema = z.object({
  termsAccepted: z.literal(true),
  gender: z.enum(['Man', 'Woman', 'Other']),
  name: z.string().trim().min(2).max(24).optional(),
});

const messageSchema = z.object({
  type: z.enum(['text', 'image', 'location', 'points', 'call']).default('text'),
  text: z.string().trim().min(1).max(2000),
  metadata: z.record(z.string(), z.unknown()).optional(),
  oneView: z.boolean().default(false),
});

function parse<T>(schema: z.ZodType<T>, value: unknown, response: Response): T | undefined {
  const result = schema.safeParse(value);
  if (!result.success) {
    response.status(400).json({ error: 'Invalid request', details: result.error.flatten() });
    return undefined;
  }
  return result.data;
}

function userById(userId: string) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
}

function auth(request: Request) {
  return (request as AuthenticatedRequest).user;
}

function refreshUser(userId: string) {
  return userById(userId) as UserRow;
}

function newBloomId() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = `BLOOM-${crypto.randomInt(100000, 1000000)}`;
    if (!db.prepare('SELECT 1 FROM users WHERE bloom_id = ?').get(candidate)) return candidate;
  }
  throw new Error('Unable to allocate a Bloom ID');
}

const NAME_ADJECTIVES = ['Bright', 'Kind', 'Calm', 'Golden', 'Gentle', 'Merry', 'Brave', 'Sunny', 'Clever', 'Warm', 'Quiet', 'Lucky', 'Cosmic', 'Velvet', 'Silver', 'Happy', 'Free', 'Curious', 'Dreamy', 'Noble', 'Fresh', 'Hidden', 'Radiant', 'Wild', 'Soft', 'Magic', 'Witty', 'Honest', 'Tender', 'Open', 'Lively', 'Patient', 'Cheerful', 'Steady', 'Jolly', 'Vivid', 'Friendly', 'Fearless', 'Charming', 'Peaceful'];
const NAME_NOUNS = ['River', 'Meadow', 'Harbor', 'Willow', 'Comet', 'Cedar', 'Robin', 'Lantern', 'Dawn', 'Ocean', 'Sparrow', 'Garden', 'Maple', 'Breeze', 'Clover', 'Beacon', 'Summit', 'Pebble', 'Orchid', 'Panda', 'Canyon', 'Aurora', 'Voyager', 'Monarch', 'Cloud', 'Forest', 'Horizon', 'Otter', 'Juniper', 'Marigold', 'Compass', 'Songbird', 'Skylark', 'Meadowlark', 'Firefly', 'Seashell', 'Daybreak', 'Starling', 'Bluebird', 'Wildflower'];

function newDisplayName() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const adjective = NAME_ADJECTIVES[crypto.randomInt(NAME_ADJECTIVES.length)];
    const noun = NAME_NOUNS[crypto.randomInt(NAME_NOUNS.length)];
    const candidate = `${adjective} ${noun}`;
    if (!db.prepare('SELECT 1 FROM users WHERE lower(name)=lower(?)').get(candidate)) return candidate;
  }
  return `Kind River ${crypto.randomInt(1000, 10000)}`;
}

function serializeMessage(row: Record<string, unknown>) {
  return { id: row.id, conversationId: row.conversation_id, senderId: row.sender_id, type: row.type, text: row.text, metadata: JSON.parse(String(row.metadata)), oneView: Boolean(row.one_view), viewedAt: row.viewed_at, createdAt: row.created_at };
}

function isBlockedBetween(userA: string, userB: string) {
  return Boolean(db.prepare('SELECT 1 FROM blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)').get(userA, userB, userB, userA));
}

api.post('/sessions', (request, response) => {
  const body = parse(sessionSchema, request.body, response);
  if (!body) return;
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const userId = id('usr');
  const timestamp = now();
  const bloomId = newBloomId();
  const name = body.name ?? newDisplayName();
  const avatar = `bloom-avatar://${body.gender.toLowerCase()}/${crypto.randomInt(AVATAR_COUNTS[body.gender])}`;
  db.prepare(`INSERT INTO users (id, token_hash, bloom_id, name, avatar, gender, interests, points, created_at, updated_at, name_confirmed) VALUES (?, ?, ?, ?, ?, ?, '[]', 120, ?, ?, ?)`)
    .run(userId, tokenHash(rawToken), bloomId, name, avatar, body.gender, timestamp, timestamp, Number(Boolean(body.name)));
  response.status(201).json({ token: rawToken, user: privateUser(refreshUser(userId)) });
});

// Billing providers authenticate with a server secret, not a user's session token.
api.post('/billing/webhook', (request, response) => {
  const secret = process.env.BILLING_WEBHOOK_SECRET;
  const supplied = request.header('x-bloom-billing-secret') ?? '';
  if (!secret || secret.length < 32 || Buffer.byteLength(secret) !== Buffer.byteLength(supplied) ||
      !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(supplied))) return response.status(401).json({ error: 'Invalid billing signature' });
  const body = parse(z.object({ userId: z.string(), provider: z.string(), plan: z.string(), externalId: z.string(), status: z.enum(['active', 'cancelled', 'expired']), expiresAt: z.string().datetime().nullable() }), request.body, response); if (!body) return;
  const user = userById(body.userId); if (!user) return response.status(404).json({ error: 'User not found' });
  db.transaction(() => {
    db.prepare('INSERT INTO subscriptions (id, user_id, provider, plan, status, external_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id('sub'), body.userId, body.provider, body.plan, body.status, body.externalId, body.expiresAt, now());
    db.prepare('UPDATE users SET premium_until=?, updated_at=? WHERE id=?').run(body.status === 'active' ? body.expiresAt : null, now(), body.userId);
    if (body.status === 'active' && body.expiresAt && Date.parse(body.expiresAt) > Date.now()) clearAdStateOnPremium(body.userId);
  })();
  publishToUser(body.userId, { type: 'data.changed', at: now() });
  publishDirectoryChanged();
  response.json({ received: true });
});
api.use('/coins/billing', coinBillingApi);

// Before registration there is no user identity for a persistent check.
api.get('/ads/preflight/status', (_request, response) => response.json({ enabled: Boolean((db.prepare('SELECT enabled FROM ad_config WHERE id=1').get() as { enabled: number }).enabled) }));
api.get('/ads/preflight/probe/:channel/:nonce', (request, response) => {
  if (!['display', 'video'].includes(request.params.channel) || !/^[A-Za-z0-9_-]{16,80}$/.test(request.params.nonce)) return response.status(400).json({ error: 'Invalid probe' });
  response.setHeader('Cache-Control', 'no-store');
  response.json({ ok: true });
});

api.use(authenticate);
api.use((_request, _response, next) => { expireChats(); next(); });
api.use('/ads', advertisingApi);
api.use('/creator', creatorApi);
api.use('/coins', coinsApi);

api.get('/me', (request, response) => response.json({ user: privateUser(auth(request)) }));
const pushTokenSchema = z.string().max(250).regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/);
api.post('/me/push-devices', (request, response) => {
  const body = parse(z.object({ token: pushTokenSchema, platform: z.enum(['android', 'ios']), userId: z.string().min(1) }).strict(), request.body, response);
  if (!body) return;
  const user = auth(request);
  if (body.userId !== user.id) return response.status(403).json({ error: 'Session changed; retry notification registration' });
  db.transaction(() => {
    // Reassigning a phone must discard notifications queued for its previous account.
    db.prepare('DELETE FROM push_deliveries WHERE token=? AND notification_id IN (SELECT id FROM notifications WHERE user_id<>?)').run(body.token, user.id);
    db.prepare(`INSERT INTO push_devices (token,user_id,platform,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id,platform=excluded.platform,updated_at=excluded.updated_at`)
      .run(body.token, user.id, body.platform, now());
  })();
  response.status(204).end();
});
api.delete('/me/push-devices', (request, response) => {
  const body = parse(z.object({ token: pushTokenSchema }).strict(), request.body, response);
  if (!body) return;
  db.prepare('DELETE FROM push_devices WHERE token=? AND user_id=?').run(body.token, auth(request).id);
  response.status(204).end();
});
api.get('/conversations/:conversationId/call-invitation', (request, response) => {
  const user = auth(request);
  const invitation = db.prepare(`SELECT i.call_id AS callId,i.sender_id AS senderId,i.mode,i.expires_at AS expiresAt
    FROM call_invitations i JOIN conversations c ON c.id=i.conversation_id
    WHERE i.conversation_id=? AND i.recipient_id=? AND i.expires_at>? AND c.ended_at IS NULL AND c.created_at>?
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=i.sender_id AND b.blocked_id=i.recipient_id) OR (b.user_id=i.recipient_id AND b.blocked_id=i.sender_id))`)
    .get(request.params.conversationId, user.id, Date.now(), new Date(Date.now() - CHAT_LIFETIME_MS).toISOString());
  response.json({ invitation: invitation ?? null });
});
api.delete('/me', (request, response) => {
  if (!parse(z.object({ confirmation: z.literal('RESET_ANONYMOUS_PROFILE') }).strict(), request.body, response)) return;
  const userId = auth(request).id;
  const conversations = db.prepare('SELECT id, user_a, user_b FROM conversations WHERE user_a=? OR user_b=?').all(userId, userId) as { id: string; user_a: string; user_b: string }[];
  const peers = db.prepare(`SELECT friend_id AS id FROM friends WHERE user_id=?
    UNION SELECT sender_id FROM friend_requests WHERE receiver_id=?
    UNION SELECT receiver_id FROM friend_requests WHERE sender_id=?`).all(userId, userId, userId) as { id: string }[];
  db.transaction(() => {
    // These records use SET NULL or have no foreign key; remove identifying content before cascades.
    db.prepare('DELETE FROM notifications WHERE actor_id=?').run(userId);
    db.prepare(`DELETE FROM creator_admin_events WHERE
      (entity_type='application' AND entity_id IN (SELECT id FROM creator_applications WHERE user_id=?)) OR
      (entity_type='withdrawal' AND entity_id IN (SELECT id FROM creator_withdrawals WHERE user_id=?))`).run(userId, userId);
    db.prepare('DELETE FROM coin_vouchers WHERE creator_user_id=?').run(userId);
    db.prepare("UPDATE coin_transactions SET note='', reference_id=NULL WHERE related_user_id=?").run(userId);
    // Foreign keys remove the profile, chats/media, relationships, mail, wallet and creator data atomically.
    db.prepare('DELETE FROM users WHERE id=?').run(userId);
  })();
  disconnectDeletedUser(userId);
  const affected = new Set(peers.map(peer => peer.id));
  for (const conversation of conversations) {
    releaseMatch(conversation.id);
    const peerId = conversation.user_a === userId ? conversation.user_b : conversation.user_a;
    affected.add(peerId);
    publishToUser(peerId, { type: 'conversation.expired', conversationId: conversation.id, at: now() });
  }
  for (const peerId of affected) publishToUser(peerId, { type: 'friend.data.changed', partnerId: userId, at: now() });
  response.status(204).end();
});
api.patch('/me/preferences', (request, response) => {
  const body = parse(z.object({ theme: z.enum(['light', 'dark']).optional(), fontScale: z.number().min(0.8).max(1.5).optional() }).refine((value) => value.theme !== undefined || value.fontScale !== undefined), request.body, response);
  if (!body) return;
  const user = auth(request);
  db.prepare('UPDATE users SET theme=?, font_scale=?, updated_at=? WHERE id=?').run(body.theme ?? user.theme, body.fontScale ?? user.font_scale, now(), user.id);
  response.json({ user: privateUser(refreshUser(user.id)) });
});

api.patch('/me/location', (request, response) => {
  const body = parse(z.object({
    userId: z.string().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    city: z.string().trim().max(60).optional(),
    area: z.string().trim().max(80).optional(),
    country: z.string().trim().max(60).optional(),
    countryCode: z.string().trim().max(4).optional(),
    originCountry: z.string().trim().max(60).optional(),
    originCountryCode: z.string().trim().max(4).optional(),
    locationConsent: z.boolean().optional(),
  }), request.body, response);
  if (!body) return;
  const user = auth(request);
  if (body.userId && body.userId !== user.id) return response.status(403).json({ error: 'Session changed; retry location detection' });
  const locMeta = resolveCountryMeta(body.country ?? user.country, body.countryCode ?? user.country_code);
  const originCountryInput = body.originCountry ?? (user.origin_country || locMeta.country);
  const originCodeInput = body.originCountryCode ?? (user.origin_country_code || locMeta.countryCode);
  const originMeta = resolveCountryMeta(originCountryInput, originCodeInput);
  const nextLat = body.latitude === undefined ? user.latitude : body.latitude;
  const nextLng = body.longitude === undefined ? user.longitude : body.longitude;
  const nextCity = body.city ?? user.city;
  const nextArea = body.area ?? user.area;
  const nextConsent = body.locationConsent === undefined ? user.location_consent : Number(body.locationConsent);
  const timestamp = now();
  db.prepare(`UPDATE users SET latitude=?, longitude=?, city=?, area=?, country=?, country_code=?, flag=?, origin_country=?, origin_country_code=?, origin_flag=?, location_consent=?, location_updated_at=?, updated_at=? WHERE id=?`)
    .run(nextLat, nextLng, nextCity, nextArea, locMeta.country, locMeta.countryCode, locMeta.flag, originMeta.country, originMeta.countryCode, originMeta.flag, nextConsent, timestamp, timestamp, user.id);
  response.json({ user: privateUser(refreshUser(user.id)) });
});

api.get('/rtc/ice-servers', (request, response) => {
  const user = auth(request);
  const iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turnUrls = process.env.TURN_URL?.split(',').map((value) => value.trim()).filter(Boolean) ?? [];
  const turnSecret = process.env.TURN_SHARED_SECRET;
  if (turnUrls.length && turnSecret) {
    const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60;
    const username = `${expiresAt}:${user.id}`;
    const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
    iceServers.push({ urls: turnUrls, username, credential });
  }
  response.json({ iceServers });
});

api.patch('/me/mode', (request, response) => {
  const body = parse(z.object({ mode: z.enum(['user', 'creator']) }), request.body, response);
  if (!body) return;
  const user = auth(request);
  // This preference exposes application tools only; it never grants creator approval.
  db.prepare('UPDATE users SET app_mode=?, updated_at=? WHERE id=?').run(body.mode, now(), user.id);
  response.json({ user: privateUser(refreshUser(user.id)) });
});

api.patch('/me/picture', (request, response) => {
  const body = parse(z.object({ picture: z.string().max(2_800_000) }), request.body, response);
  if (!body) return;
  const user = auth(request);
  const avatar = /^bloom-avatar:\/\/(man|woman|other)\/(0|[1-9]\d*)$/.exec(body.picture);
  if (avatar && (avatar[1] !== user.gender.toLowerCase() || Number(avatar[2]) >= AVATAR_COUNTS[user.gender])) return response.status(400).json({ error: 'Invalid avatar selection' });
  if (!avatar) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.picture);
    if (!match) return response.status(400).json({ error: 'Choose a JPEG, PNG or WebP image' });
    const bytes = Buffer.from(match[2], 'base64');
    const signature = bytes.subarray(0, 12).toString('hex');
    const valid = match[1] === 'image/jpeg' ? signature.startsWith('ffd8ff') : match[1] === 'image/png' ? signature.startsWith('89504e470d0a1a0a') : signature.startsWith('52494646') && bytes.subarray(8,12).toString() === 'WEBP';
    if (!valid || bytes.length < 32 || bytes.length > 2_000_000) return response.status(400).json({ error: 'Invalid image or image exceeds 2 MB' });
  }
  db.prepare('UPDATE users SET avatar=?, picture_selected=1, updated_at=? WHERE id=?').run(body.picture, now(), user.id);
  response.json({ user: privateUser(refreshUser(user.id)) });
});

api.patch('/me', (request, response) => {
  const body = parse(z.object({
    age: z.number().int().min(18).max(120).optional(),
    ageConfirmed: z.literal(true).optional(),
    name: z.string().trim().min(2).max(24).optional(),
    gender: z.enum(['Man', 'Woman', 'Other']).optional(),
    about: z.string().trim().max(280).optional(),
    interests: z.array(z.string().trim().min(1).max(30)).max(8).optional(),
    city: z.string().trim().max(50).optional(),
    area: z.string().trim().max(80).optional(),
    country: z.string().trim().max(50).optional(),
    countryCode: z.string().trim().max(4).optional(),
    originCountry: z.string().trim().max(50).optional(),
    originCountryCode: z.string().trim().max(4).optional(),
    language: z.string().trim().max(40).optional(),
    locationConsent: z.boolean().optional(),
  }), request.body, response);
  if (!body) return;
  const user = auth(request);
  const locMeta = resolveCountryMeta(body.country ?? user.country, body.countryCode ?? user.country_code);
  const originMeta = resolveCountryMeta(body.originCountry ?? (user.origin_country || locMeta.country), body.originCountryCode ?? (user.origin_country_code || locMeta.countryCode));
  if ((body.age !== undefined || body.ageConfirmed) && (body.age === undefined || body.ageConfirmed !== true)) return response.status(400).json({ error: 'Enter and explicitly confirm your actual age (18-120)' });
  const next = {
    name: body.name ?? user.name,
    gender: body.gender ?? user.gender,
    about: body.about ?? user.about,
    interests: JSON.stringify(body.interests ?? JSON.parse(user.interests)),
    city: body.city ?? user.city,
    area: body.area ?? user.area,
    country: locMeta.country,
    countryCode: locMeta.countryCode,
    flag: locMeta.flag !== '🌍' ? locMeta.flag : user.flag,
    originCountry: originMeta.country,
    originCountryCode: originMeta.countryCode,
    originFlag: originMeta.flag !== '🌍' ? originMeta.flag : (user.origin_flag || user.flag),
    language: body.language ?? user.language,
    locationConsent: body.locationConsent === undefined ? user.location_consent : Number(body.locationConsent),
  };
  db.prepare('UPDATE users SET name=?, gender=?, about=?, interests=?, city=?, area=?, country=?, country_code=?, flag=?, origin_country=?, origin_country_code=?, origin_flag=?, language=?, location_consent=?, updated_at=? WHERE id=?')
    .run(next.name, next.gender, next.about, next.interests, next.city, next.area, next.country, next.countryCode, next.flag, next.originCountry, next.originCountryCode, next.originFlag, next.language, next.locationConsent, now(), user.id);
  db.prepare('UPDATE users SET age=?, age_confirmed=?, name_confirmed=? WHERE id=?').run(body.age ?? user.age, body.ageConfirmed ? 1 : user.age_confirmed, body.name !== undefined ? 1 : user.name_confirmed, user.id);
  response.json({ user: privateUser(refreshUser(user.id)) });
});

api.get('/users/:userId/profile', (request, response) => {
  const viewer = auth(request);
  const target = userById(request.params.userId);
  if (!target) return response.status(404).json({ error: 'Person not found' });
  const blockedByMe = Boolean(db.prepare('SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=?').get(viewer.id, target.id));
  const blockedMe = Boolean(db.prepare('SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=?').get(target.id, viewer.id));
  if (blockedMe) return response.status(403).json({ error: 'Profile unavailable' });
  const isFriend = Boolean(db.prepare('SELECT 1 FROM friends WHERE user_id=? AND friend_id=? AND approved_at IS NOT NULL').get(viewer.id, target.id));
  const friendPending = Boolean(db.prepare('SELECT 1 FROM friend_requests WHERE sender_id=? AND receiver_id=?').get(viewer.id, target.id));
  const friendIncoming = Boolean(db.prepare('SELECT 1 FROM friend_requests WHERE sender_id=? AND receiver_id=?').get(target.id, viewer.id));
  const likedRow = db.prepare('SELECT kind FROM likes WHERE user_id=? AND liked_id=?').get(viewer.id, target.id) as { kind: string } | undefined;
  const coinStats = db.prepare(`SELECT COUNT(*) AS receivedCount, COALESCE(SUM(purchased_delta + earned_delta), 0) AS totalReceived FROM coin_transactions WHERE user_id=? AND type='transfer_received'`).get(target.id) as { receivedCount: number; totalReceived: number };
  response.json({
    profile: {
      ...publicUser(target, viewer),
      online: isUserOnline(target.id),
      isFriend,
      friendPending,
      friendIncoming,
      isBlocked: blockedByMe,
      likedKind: likedRow?.kind ?? null,
      coinsReceivedCount: coinStats.receivedCount ?? 0,
      totalCoinsReceived: coinStats.totalReceived ?? 0,
    },
  });
});

api.get('/people', (request, response) => {
  const user = auth(request);
  const query = String(request.query.query ?? '').trim().toLowerCase();
  const gender = String(request.query.gender ?? 'All');
  const realMembersOnly = process.env.NODE_ENV === 'production' ? 'AND u.is_demo = 0' : '';
  const rows = db.prepare(`SELECT * FROM users u WHERE u.id <> ? ${realMembersOnly}
    AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)
    AND u.id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?)
    AND NOT EXISTS (SELECT 1 FROM friends f WHERE f.user_id = ? AND f.friend_id = u.id AND f.approved_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM conversations c WHERE (c.user_a = ? AND c.user_b = u.id) OR (c.user_b = ? AND c.user_a = u.id))
    ORDER BY u.is_demo ASC, u.updated_at DESC LIMIT 100`).all(user.id, user.id, user.id, user.id, user.id, user.id) as UserRow[];
  const people = rows
    .filter((person) => (gender === 'All' || person.gender === gender) && (!query || `${person.name} ${person.country} ${person.city} ${person.interests}`.toLowerCase().includes(query)))
    .map((person) => ({ ...publicUser(person, user), online: isUserOnline(person.id) }));
  response.json({ people });
});

api.get('/people/nearby', (request, response) => {
  const viewer = auth(request);
  const radiusParam = Number(request.query.radiusKm ?? 0);
  const maxRadiusKm = Number.isFinite(radiusParam) && radiusParam > 0 ? radiusParam : null;
  const gender = String(request.query.gender ?? 'All');
  const realMembersOnly = process.env.NODE_ENV === 'production' ? 'AND u.is_demo = 0' : '';
  const rows = db.prepare(`SELECT * FROM users u WHERE u.id <> ? ${realMembersOnly}
    AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)
    AND u.id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?)
    ORDER BY u.is_demo ASC, u.updated_at DESC LIMIT 150`).all(viewer.id, viewer.id, viewer.id) as UserRow[];

  const enriched = rows
    .filter((person) => gender === 'All' || person.gender === gender)
    .map((person) => ({ ...publicUser(person, viewer), online: isUserOnline(person.id) }))
    .filter((person) => {
      if (maxRadiusKm === null) return true;
      if (person.distanceKm === null) return false;
      return person.distanceKm <= maxRadiusKm;
    })
    .sort((a, b) => {
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return Number(Boolean(b.online)) - Number(Boolean(a.online));
    });

  response.json({
    viewerHasLocation: typeof viewer.latitude === 'number' && typeof viewer.longitude === 'number',
    viewerPremium: isPremium(viewer),
    viewerCity: viewer.city,
    viewerCountry: viewer.country,
    viewerFlag: viewer.flag,
    people: enriched,
  });
});

// Daily Dating Cards
api.get('/dating/cards', (request, response) => {
  const viewer = auth(request);
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.parse(`${today}T00:00:00.000Z`) + 86400_000).toISOString();
  const realMembersOnly = process.env.NODE_ENV === 'production' ? 'AND u.is_demo = 0' : '';
  const candidates = db.prepare(`SELECT * FROM users u WHERE u.id <> ? ${realMembersOnly}
    AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)
    AND u.id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?)
    LIMIT 200`).all(viewer.id, viewer.id, viewer.id) as UserRow[];
  const swipedTodayRows = db.prepare('SELECT target_id FROM dating_swipes WHERE user_id=? AND swipe_date=?').all(viewer.id, today) as { target_id: string }[];
  const swipedSet = new Set(swipedTodayRows.map((row) => row.target_id));

  // Deterministic daily order so suggestions refresh cleanly every day
  const ordered = [...candidates].sort((a, b) => {
    const hashA = crypto.createHash('sha256').update(`${viewer.id}:${today}:${a.id}`).digest('hex');
    const hashB = crypto.createHash('sha256').update(`${viewer.id}:${today}:${b.id}`).digest('hex');
    return hashA.localeCompare(hashB);
  }).slice(0, 20);

  const cards = ordered
    .filter((person) => !swipedSet.has(person.id))
    .map((person) => ({ ...publicUser(person, viewer), online: isUserOnline(person.id) }));

  response.json({
    date: today,
    refreshesAt: tomorrow,
    totalToday: ordered.length,
    swipedToday: swipedSet.size,
    remaining: cards.length,
    cards,
  });
});

api.post('/dating/cards/:targetId/swipe', (request, response) => {
  const body = parse(z.object({ action: z.enum(['like', 'pass', 'super']) }), request.body, response);
  if (!body) return;
  const viewer = auth(request);
  const target = userById(request.params.targetId);
  if (!target || target.id === viewer.id) return response.status(404).json({ error: 'Person not found' });
  if (isBlockedBetween(viewer.id, target.id)) return response.status(403).json({ error: 'Action unavailable' });
  if (body.action === 'super' && !isPremium(viewer)) return response.status(402).json({ error: 'Premium required for Super Like', code: 'PREMIUM_REQUIRED' });
  const today = new Date().toISOString().slice(0, 10);
  const timestamp = now();
  const previousLike = db.prepare('SELECT kind FROM likes WHERE user_id=? AND liked_id=?').get(viewer.id, target.id) as { kind: string } | undefined;
  let mutual = false;
  db.transaction(() => {
    db.prepare(`INSERT INTO dating_swipes (user_id, target_id, action, swipe_date, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, target_id, swipe_date) DO UPDATE SET action=excluded.action, created_at=excluded.created_at`)
      .run(viewer.id, target.id, body.action, today, timestamp);
    if (body.action === 'like' || body.action === 'super') {
      db.prepare(`INSERT INTO likes (user_id, liked_id, kind, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, liked_id) DO UPDATE SET kind=excluded.kind, created_at=excluded.created_at`)
        .run(viewer.id, target.id, body.action, timestamp);
      mutual = Boolean(db.prepare('SELECT 1 FROM likes WHERE user_id=? AND liked_id=?').get(target.id, viewer.id));
    }
  })();
  if ((body.action === 'like' || body.action === 'super') && previousLike?.kind !== body.action) {
    createNotification(
      target.id,
      mutual ? 'dating_mutual' : 'dating_like',
      mutual ? `Mutual match with ${viewer.name}!` : `${viewer.name} ${body.action === 'super' ? 'Super Liked' : 'liked'} your card`,
      mutual ? `You and ${viewer.name} liked each other on Daily Dating Cards!` : `Open Daily Dating Cards to check them out.`,
      viewer.id,
      viewer.id
    );
    publishToUser(target.id, { type: mutual ? 'dating.mutual' : 'dating.liked', fromUser: publicUser(viewer, target), kind: body.action, at: timestamp });
    if (mutual && !previousLike) createNotification(viewer.id, 'dating_mutual', 'You have a mutual match!', `You and ${target.name} liked each other.`, target.id, target.id);
  }
  response.status(201).json({ swiped: true, action: body.action, mutual });
});

api.post('/matches', (request, response) => {
  const body = parse(z.object({ preference: z.enum(['Random', 'Male', 'Female']), mode: z.enum(['Text', 'Voice', 'Video']).default('Text') }), request.body, response);
  if (!body) return;
  const user = auth(request);
  if (!isUserOnline(user.id)) return response.status(409).json({ error: 'Connect to live matching before searching' });
  const activeId = matchingConversation(user.id);
  if (activeId) {
    const active = db.prepare('SELECT user_a, user_b, created_at FROM conversations WHERE id = ? AND ended_at IS NULL').get(activeId) as { user_a: string; user_b: string; created_at: string } | undefined;
    if (active) {
      const partner = userById(active.user_a === user.id ? active.user_b : active.user_a) as UserRow;
      return response.json({ conversationId: activeId, createdAt: active.created_at, callUnlocks: callUnlockStatus(active.created_at, isPremium(user), user.id), partner: publicUser(partner, user), user: privateUser(user) });
    }
    releaseMatch(activeId);
  }
  const adAccess = adAccessForMatch(user);
  if (adAccess === 'blocked') return response.status(403).json({ error: 'Advertisement delivery is blocked. Retry the ad check or use Premium.', code: 'AD_BLOCKED' });
  if (adAccess === 'check_required') return response.status(428).json({ error: 'Check advertisement delivery before starting a chat', code: 'AD_CHECK_REQUIRED' });
  const gender = body.preference === 'Male' ? 'Man' : body.preference === 'Female' ? 'Woman' : null;
  if (gender && !isPremium(user) && user.points < 50) return response.status(402).json({ error: 'Premium or 50 Bloom points required', code: 'PREMIUM_REQUIRED' });
  const queued = waitingUsers().find(([candidateId, entry]) => {
    if (candidateId === user.id || !isUserOnline(candidateId) || isMatching(candidateId)) return false;
    const candidate = userById(candidateId);
    if (!candidate || candidate.is_demo || (gender && candidate.gender !== gender)) return false;
    if (entry.preference !== 'Random' && !isPremium(candidate) && candidate.points < 50) return false;
    if (entry.preference === 'Male' && user.gender !== 'Man') return false;
    if (entry.preference === 'Female' && user.gender !== 'Woman') return false;
    return !isBlockedBetween(user.id, candidateId);
  });
  if (!queued) {
    queueMatch(user.id, body.preference);
    return response.status(202).json({ waiting: true });
  }
  const partner = userById(queued[0]) as UserRow;
  const conversationId = id('con');
  const timestamp = now();
  db.transaction(() => {
    if (gender && !isPremium(user)) db.prepare('UPDATE users SET points = points - 50, updated_at = ? WHERE id = ?').run(timestamp, user.id);
    if (queued[1].preference !== 'Random' && !isPremium(partner)) db.prepare('UPDATE users SET points = points - 50, updated_at = ? WHERE id = ?').run(timestamp, partner.id);
    db.prepare('INSERT INTO conversations (id, user_a, user_b, created_at) VALUES (?, ?, ?, ?)').run(conversationId, user.id, partner.id, timestamp);
    db.prepare('INSERT INTO match_history (id, conversation_id, user_a, user_b, preference, mode, matched_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id('mh'), conversationId, user.id, partner.id, body.preference, body.mode, timestamp);
  })();
  reserveMatch(user.id, partner.id, conversationId);
  publishToUser(partner.id, { type: 'match.invite', conversationId, fromUserId: user.id, createdAt: timestamp, at: timestamp });
  response.status(201).json({ conversationId, createdAt: timestamp, callUnlocks: callUnlockStatus(timestamp, isPremium(user), user.id), partner: publicUser(partner, user), user: privateUser(refreshUser(user.id)) });
});

api.delete('/matches/waiting', (request, response) => {
  leaveMatchQueue(auth(request).id);
  response.status(204).end();
});

api.get('/matches/history', (request, response) => {
  const user = auth(request);
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM match_history WHERE user_a=? OR user_b=?').get(user.id, user.id) as { count: number };
  if (!isPremium(user)) {
    return response.status(402).json({
      error: 'Match History is a Bloom Premium feature. Upgrade to view all your previous matches.',
      code: 'PREMIUM_REQUIRED',
      totalMatches: countRow.count,
    });
  }
  const rows = db.prepare(`
    SELECT * FROM match_history
    WHERE user_a=? OR user_b=?
    ORDER BY matched_at DESC LIMIT 100
  `).all(user.id, user.id) as { id: string; conversation_id: string | null; user_a: string; user_b: string; preference: string; mode: string; matched_at: string; ended_at: string | null }[];

  const history = rows.map((row) => {
    const partnerId = row.user_a === user.id ? row.user_b : row.user_a;
    const partner = userById(partnerId);
    if (!partner) return null;
    const isFriend = Boolean(db.prepare('SELECT 1 FROM friends WHERE user_id=? AND friend_id=? AND approved_at IS NOT NULL').get(user.id, partnerId));
    const isBlocked = isBlockedBetween(user.id, partnerId);
    const durationSeconds = row.ended_at ? Math.max(0, Math.floor((Date.parse(row.ended_at) - Date.parse(row.matched_at)) / 1000)) : null;
    return {
      id: row.id,
      conversationId: row.conversation_id,
      partner: { ...publicUser(partner, user), online: isUserOnline(partner.id) },
      preference: row.preference,
      mode: row.mode,
      matchedAt: row.matched_at,
      endedAt: row.ended_at,
      durationSeconds,
      isFriend,
      isBlocked,
    };
  }).filter(Boolean);

  response.json({ totalMatches: countRow.count, history });
});

api.post('/matches/:conversationId/end', (request, response) => {
  const user = auth(request);
  const conversation = db.prepare('SELECT user_a, user_b FROM conversations WHERE id = ? AND (user_a = ? OR user_b = ?)').get(request.params.conversationId, user.id, user.id) as { user_a: string; user_b: string } | undefined;
  if (!conversation) return response.status(404).json({ error: 'Match not found' });
  const timestamp = now();
  const ended = db.prepare('UPDATE conversations SET ended_at = ? WHERE id = ? AND ended_at IS NULL').run(timestamp, request.params.conversationId);
  db.prepare('UPDATE match_history SET ended_at = ? WHERE conversation_id = ? AND ended_at IS NULL').run(timestamp, request.params.conversationId);
  if (ended.changes) {
    for (const dueUserId of recordCompletedConversation(request.params.conversationId, [conversation.user_a, conversation.user_b])) {
      publishToUser(dueUserId, { type: 'ad.due', at: timestamp });
    }
  }
  releaseMatch(request.params.conversationId);
  publishToUser(conversation.user_a === user.id ? conversation.user_b : conversation.user_a, { type: 'match.ended', conversationId: request.params.conversationId, at: timestamp });
  response.status(204).end();
});

api.get('/friends', (request, response) => {
  const user = auth(request);
  const rows = db.prepare('SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.approved_at IS NOT NULL ORDER BY f.approved_at DESC').all(user.id) as UserRow[];
  response.json({ friends: rows.map((person) => ({ ...publicUser(person, user), online: isUserOnline(person.id) })) });
});

api.get('/friend-requests', (request, response) => {
  const user = auth(request);
  const incoming = db.prepare('SELECT u.* FROM friend_requests r JOIN users u ON u.id = r.sender_id WHERE r.receiver_id = ? ORDER BY r.created_at DESC').all(user.id) as UserRow[];
  const outgoing = db.prepare('SELECT u.* FROM friend_requests r JOIN users u ON u.id = r.receiver_id WHERE r.sender_id = ? ORDER BY r.created_at DESC').all(user.id) as UserRow[];
  response.json({
    incoming: incoming.map((person) => ({ ...publicUser(person, user), online: isUserOnline(person.id) })),
    outgoing: outgoing.map((person) => person.id),
    outgoingProfiles: outgoing.map((person) => ({ ...publicUser(person, user), online: isUserOnline(person.id) })),
  });
});

api.post('/friends/:friendId', (request, response) => {
  const user = auth(request); const friend = userById(request.params.friendId);
  if (!friend || friend.id === user.id) return response.status(404).json({ error: 'Person not found' });
  if (isBlockedBetween(user.id, friend.id)) return response.status(403).json({ error: 'Friend request unavailable' });
  if (db.prepare('SELECT 1 FROM friends WHERE user_id=? AND friend_id=? AND approved_at IS NOT NULL').get(user.id, friend.id)) return response.json({ status: 'friends', friend: publicUser(friend, user) });
  if (db.prepare('SELECT 1 FROM friend_requests WHERE sender_id=? AND receiver_id=?').get(friend.id, user.id)) {
    return response.status(409).json({ error: 'This person already sent you a friend request. Accept their request instead.', code: 'FRIEND_REQUEST_RECEIVED' });
  }
  const timestamp = now();
  const inserted = db.prepare('INSERT OR IGNORE INTO friend_requests (sender_id, receiver_id, created_at) VALUES (?, ?, ?)').run(user.id, friend.id, timestamp);
  if (inserted.changes) {
    createNotification(friend.id, 'friend_request', 'New friend request', `${user.name} sent you a friend request.`, user.id, user.id);
    publishToUser(friend.id, { type: 'friend.requested', fromUserId: user.id, at: timestamp });
  }
  response.status(201).json({ status: 'pending', friend: publicUser(friend, user) });
});

api.post('/friend-requests/:senderId/accept', (request, response) => {
  const user = auth(request); const sender = userById(request.params.senderId);
  if (sender && isBlockedBetween(user.id, sender.id)) return response.status(403).json({ error: 'Friend request unavailable' });
  if (sender && db.prepare('SELECT 1 FROM friends WHERE user_id=? AND friend_id=? AND approved_at IS NOT NULL').get(user.id, sender.id)) return response.json({ friend: publicUser(sender, user) });
  if (!sender || !db.prepare('SELECT 1 FROM friend_requests WHERE sender_id=? AND receiver_id=?').get(sender.id, user.id)) return response.status(404).json({ error: 'Friend request not found' });
  const timestamp = now();
  db.transaction(() => {
    db.prepare('DELETE FROM friend_requests WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)').run(sender.id, user.id, user.id, sender.id);
    db.prepare('INSERT INTO friends (user_id, friend_id, created_at, approved_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, friend_id) DO UPDATE SET approved_at=excluded.approved_at').run(user.id, sender.id, timestamp, timestamp);
    db.prepare('INSERT INTO friends (user_id, friend_id, created_at, approved_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, friend_id) DO UPDATE SET approved_at=excluded.approved_at').run(sender.id, user.id, timestamp, timestamp);
  })();
  createNotification(sender.id, 'friend_accepted', 'Friend request accepted', `${user.name} accepted your friend request. You can now chat anytime!`, user.id, user.id);
  publishToUser(sender.id, { type: 'friend.added', friend: publicUser(user, sender), at: timestamp });
  response.json({ friend: publicUser(sender, user) });
});

api.delete('/friend-requests/:senderId', (request, response) => {
  const user = auth(request);
  const removed = db.prepare('DELETE FROM friend_requests WHERE sender_id=? AND receiver_id=?').run(request.params.senderId, user.id);
  if (removed.changes > 0) publishToUser(request.params.senderId, { type: 'friend.request.declined', partnerId: user.id, at: now() });
  response.status(204).end();
});

api.delete('/friends/:friendId', (request, response) => {
  const user = auth(request);
  db.transaction(() => {
    db.prepare('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(user.id, request.params.friendId);
    db.prepare('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(request.params.friendId, user.id);
    db.prepare('DELETE FROM friend_requests WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)').run(user.id, request.params.friendId, request.params.friendId, user.id);
  })();
  publishToUser(user.id, { type: 'friend.data.changed', partnerId: request.params.friendId, at: now() });
  publishToUser(request.params.friendId, { type: 'friend.data.changed', partnerId: user.id, at: now() });
  response.status(204).end();
});

// Block & Unblock Management
api.get('/blocks', (request, response) => {
  const user = auth(request);
  const rows = db.prepare(`
    SELECT u.*, b.created_at AS blocked_at
    FROM blocks b
    JOIN users u ON u.id = b.blocked_id
    WHERE b.user_id = ?
    ORDER BY b.created_at DESC
  `).all(user.id) as (UserRow & { blocked_at: string })[];
  response.json({
    blocked: rows.map((row) => ({
      ...publicUser(row, user),
      blockedAt: row.blocked_at,
    })),
  });
});

api.post('/blocks/:blockedId', (request, response) => {
  const user = auth(request); const blocked = userById(request.params.blockedId);
  if (!blocked || blocked.id === user.id) return response.status(404).json({ error: 'Person not found' });
  const timestamp = now();
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(user.id, blocked.id, timestamp);
    db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(user.id, blocked.id, blocked.id, user.id);
    db.prepare('DELETE FROM friend_requests WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)').run(user.id, blocked.id, blocked.id, user.id);
    db.prepare('UPDATE conversations SET ended_at = ? WHERE ended_at IS NULL AND ((user_a = ? AND user_b = ?) OR (user_a = ? AND user_b = ?))').run(timestamp, user.id, blocked.id, blocked.id, user.id);
    db.prepare('UPDATE match_history SET ended_at = ? WHERE ended_at IS NULL AND ((user_a = ? AND user_b = ?) OR (user_a = ? AND user_b = ?))').run(timestamp, user.id, blocked.id, blocked.id, user.id);
  })();
  const activeConversation = db.prepare('SELECT id FROM conversations WHERE ended_at = ? AND ((user_a=? AND user_b=?) OR (user_a=? AND user_b=?)) ORDER BY created_at DESC LIMIT 1').get(timestamp, user.id, blocked.id, blocked.id, user.id) as { id: string } | undefined;
  if (activeConversation) releaseMatch(activeConversation.id);
  publishToUser(blocked.id, { type: 'conversation.blocked', byUserId: user.id, at: timestamp });
  publishToUser(user.id, { type: 'friend.data.changed', partnerId: blocked.id, at: timestamp });
  publishToUser(blocked.id, { type: 'friend.data.changed', partnerId: user.id, at: timestamp });
  response.status(204).end();
});

api.delete('/blocks/:blockedId', (request, response) => {
  const user = auth(request);
  db.prepare('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?').run(user.id, request.params.blockedId);
  response.status(204).end();
});

// Separate General Mailbox & Creator Mailbox
api.get('/mail', (request, response) => {
  const user = auth(request);
  const mailbox = request.query.mailbox === 'creator' ? 'creator' : 'general';
  if (mailbox === 'creator' && user.app_mode !== 'creator') return response.status(403).json({ error: 'Switch to Creator Mode to open this mailbox', code: 'CREATOR_MODE_REQUIRED' });
  const folder = request.query.folder === 'sent' ? 'sent' : 'inbox';

  const rows = folder === 'inbox'
    ? db.prepare('SELECT * FROM mails WHERE recipient_id=? AND mailbox_type=? ORDER BY created_at DESC LIMIT 100').all(user.id, mailbox) as Record<string, unknown>[]
    : db.prepare('SELECT * FROM mails WHERE sender_id=? AND mailbox_type=? ORDER BY created_at DESC LIMIT 100').all(user.id, mailbox) as Record<string, unknown>[];

  const mails = rows.map((row) => {
    const sender = userById(String(row.sender_id));
    const recipient = userById(String(row.recipient_id));
    if (!sender || !recipient) return null;
    return {
      id: row.id,
      mailboxType: row.mailbox_type,
      subject: row.subject,
      body: row.body,
      readAt: row.read_at,
      createdAt: row.created_at,
      sender: { ...publicUser(sender, user), online: isUserOnline(sender.id) },
      recipient: { ...publicUser(recipient, user), online: isUserOnline(recipient.id) },
    };
  }).filter(Boolean);

  const unreadGeneral = (db.prepare("SELECT COUNT(*) AS n FROM mails WHERE recipient_id=? AND mailbox_type='general' AND read_at IS NULL").get(user.id) as { n: number }).n;
  const unreadCreator = (db.prepare("SELECT COUNT(*) AS n FROM mails WHERE recipient_id=? AND mailbox_type='creator' AND read_at IS NULL").get(user.id) as { n: number }).n;

  response.json({ mailbox, folder, mails, unreadGeneral, unreadCreator, isCreator: isApprovedCreator(user) });
});

api.get('/mail/:mailId', (request, response) => {
  const user = auth(request);
  const row = db.prepare('SELECT * FROM mails WHERE id=? AND (sender_id=? OR recipient_id=?)').get(request.params.mailId, user.id, user.id) as Record<string, unknown> | undefined;
  if (!row) return response.status(404).json({ error: 'Mail not found' });
  if (row.mailbox_type === 'creator' && user.app_mode !== 'creator') return response.status(403).json({ error: 'Switch to Creator Mode to open this mailbox', code: 'CREATOR_MODE_REQUIRED' });
  const sender = userById(String(row.sender_id));
  const recipient = userById(String(row.recipient_id));
  if (!sender || !recipient) return response.status(404).json({ error: 'Mail not found' });
  response.setHeader('Cache-Control', 'private, no-store');
  response.json({ mail: { id: row.id, mailboxType: row.mailbox_type, subject: row.subject, body: row.body, readAt: row.read_at, createdAt: row.created_at,
    sender: { ...publicUser(sender, user), online: isUserOnline(sender.id) }, recipient: { ...publicUser(recipient, user), online: isUserOnline(recipient.id) } } });
});

api.get('/mail/quote/:recipientId', (request, response) => {
  const sender = auth(request);
  const recipient = userById(request.params.recipientId);
  if (!recipient || recipient.id === sender.id) return response.status(404).json({ error: 'Recipient not found' });
  if (isBlockedBetween(sender.id, recipient.id)) return response.status(403).json({ error: 'Cannot mail this user' });
  response.setHeader('Cache-Control', 'no-store');
  response.json(mailQuote(sender.id, recipient.id));
});

api.post('/mail', (request, response) => {
  const body = parse(z.object({
    recipientId: z.string().min(1),
    mailboxType: z.enum(['general', 'creator']).default('general'),
    subject: z.string().trim().max(120).default(''),
    body: z.string().trim().min(1).max(20000),
    clientRequestId: z.string().min(8).max(120).optional(),
    expectedCost: z.number().int().min(0).max(10000).default(0),
  }), request.body, response);
  if (!body) return;
  if (mailWords(body.subject, body.body) > MAIL_WORD_LIMIT) return response.status(400).json({ error: 'Mail must be 200 words or fewer, including the subject.', code: 'MAIL_WORD_LIMIT' });
  const sender = auth(request);
  const recipient = userById(body.recipientId);
  if (!recipient || recipient.id === sender.id) return response.status(404).json({ error: 'Recipient not found' });
  if (isBlockedBetween(sender.id, recipient.id)) return response.status(403).json({ error: 'Cannot mail this user' });
  if (body.mailboxType === 'creator' && !isApprovedCreator(recipient)) {
    return response.status(400).json({ error: 'This member does not have an active Creator Mailbox. Use regular Mail instead.' });
  }
  if (body.mailboxType === 'creator' && sender.app_mode !== 'creator') return response.status(403).json({ error: 'Switch to Creator Mode to send Creator Mail', code: 'CREATOR_MODE_REQUIRED' });
  const mailId = id('ml');
  const timestamp = now();
  const payloadHash = crypto.createHash('sha256').update(JSON.stringify([recipient.id, body.mailboxType, body.subject, body.body])).digest('hex');
  let chargedCoins = 0;
  let duplicate: { mail_id: string | null; coins_spent: number } | undefined;
  try { db.transaction(() => {
    if (body.clientRequestId) {
      const previous = db.prepare('SELECT mail_id,coins_spent,payload_hash FROM mail_send_history WHERE sender_id=? AND client_request_id=?').get(sender.id, body.clientRequestId) as { mail_id: string | null; coins_spent: number; payload_hash: string } | undefined;
      if (previous) {
        if (previous.payload_hash !== payloadHash) throw Object.assign(new Error('This send request was already used for another mail.'), { status: 409, code: 'MAIL_REQUEST_CONFLICT' });
        duplicate = previous; return;
      }
    }
    const quote = mailQuote(sender.id, recipient.id);
    if (body.expectedCost !== quote.cost) throw Object.assign(new Error(`This mail costs ${quote.cost} Coins. Review the price and send again.`), { status: 409, code: 'MAIL_PRICE_CHANGED' });
    chargedCoins = quote.cost;
    if (chargedCoins) {
      const wallet = db.prepare('SELECT purchased_coins,earned_coins FROM coin_wallets WHERE user_id=?').get(sender.id) as { purchased_coins: number; earned_coins: number } | undefined;
      if (!wallet || wallet.purchased_coins + wallet.earned_coins < chargedCoins) throw Object.assign(new Error('You need 10 Coins to send another mail to this user.'), { status: 402, code: 'INSUFFICIENT_COINS' });
      const earned = Math.min(wallet.earned_coins, chargedCoins);
      const purchased = chargedCoins - earned;
      db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins-?,earned_coins=earned_coins-? WHERE user_id=?').run(purchased, earned, sender.id);
      db.prepare("INSERT INTO coin_transactions (id,user_id,type,purchased_delta,earned_delta,related_user_id,reference_id,note,created_at) VALUES (?,?,'mail_send',?,?,?,?,?,?)")
        .run(id('ctx'), sender.id, -purchased, -earned, recipient.id, mailId, 'Mail sending fee', timestamp);
    }
    db.prepare('INSERT INTO mails (id, sender_id, recipient_id, mailbox_type, subject, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(mailId, sender.id, recipient.id, body.mailboxType, body.subject, body.body, timestamp);
    db.prepare('INSERT INTO mail_send_history (id,sender_id,recipient_id,client_request_id,payload_hash,mail_id,coins_spent,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id('msh'), sender.id, recipient.id, body.clientRequestId ?? id('send'), payloadHash, mailId, chargedCoins, timestamp);
    createNotification(
      recipient.id,
      body.mailboxType === 'creator' ? 'creator_mail' : 'general_mail',
      body.mailboxType === 'creator' ? `New Creator Mail from ${sender.name}` : `New Mail from ${sender.name}`,
      body.subject ? `${body.subject}: ${body.body.slice(0, 80)}` : body.body.slice(0, 100),
      sender.id,
      mailId
    );
  }).immediate(); } catch (error) {
    const failure = error as Error & { status?: number; code?: string };
    if (!failure.status) throw error;
    return response.status(failure.status).json({ error: failure.message, code: failure.code, ...mailQuote(sender.id, recipient.id) });
  }
  if (duplicate) return response.json({ mail: null, mailId: duplicate.mail_id, chargedCoins: duplicate.coins_spent, duplicate: true });
  const mail = {
    id: mailId,
    mailboxType: body.mailboxType,
    subject: body.subject,
    body: body.body,
    readAt: null,
    createdAt: timestamp,
    sender: publicUser(sender, recipient),
    recipient: publicUser(recipient, sender),
  };
  publishToUser(recipient.id, { type: 'mail.received', mailboxType: body.mailboxType, mail, at: timestamp });
  response.status(201).json({ mail, mailId, chargedCoins, duplicate: false });
});

api.patch('/mail/:mailId/read', (request, response) => {
  const user = auth(request);
  const timestamp = now();
  const updated = db.prepare('UPDATE mails SET read_at = COALESCE(read_at, ?) WHERE id=? AND recipient_id=?').run(timestamp, request.params.mailId, user.id);
  if (!updated.changes) return response.status(404).json({ error: 'Mail not found' });
  response.json({ readAt: timestamp });
});

api.delete('/mail/:mailId', (request, response) => {
  const user = auth(request);
  const mail = db.prepare('SELECT sender_id,recipient_id FROM mails WHERE id=? AND (sender_id=? OR recipient_id=?)').get(request.params.mailId, user.id, user.id) as { sender_id: string; recipient_id: string } | undefined;
  db.prepare('DELETE FROM mails WHERE id=? AND (sender_id=? OR recipient_id=?)').run(request.params.mailId, user.id, user.id);
  if (mail) publishToUser(mail.sender_id === user.id ? mail.recipient_id : mail.sender_id, { type: 'data.changed', at: now() });
  response.status(204).end();
});

// Notifications
api.get('/notifications', (request, response) => {
  const user = auth(request);
  const rows = db.prepare("SELECT * FROM notifications WHERE user_id=? AND kind<>'chat_message' AND (?=1 OR kind<>'creator_mail') ORDER BY created_at DESC LIMIT 60").all(user.id, Number(user.app_mode === 'creator')) as Record<string, unknown>[];
  const unreadCount = (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND kind<>'chat_message' AND read_at IS NULL AND (?=1 OR kind<>'creator_mail')").get(user.id, Number(user.app_mode === 'creator')) as { n: number }).n;
  response.json({
    unreadCount,
    notifications: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      actorId: row.actor_id,
      referenceId: row.reference_id,
      readAt: row.read_at,
      createdAt: row.created_at,
    })),
  });
});

api.patch('/notifications/read-all', (request, response) => {
  const user = auth(request);
  db.prepare("UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id=? AND kind<>'chat_message' AND (?=1 OR kind<>'creator_mail')").run(now(), user.id, Number(user.app_mode === 'creator'));
  response.status(204).end();
});

api.patch('/notifications/:notificationId/read', (request, response) => {
  const user = auth(request);
  const timestamp = now();
  const row = db.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=? AND (?=1 OR kind<>'creator_mail') RETURNING read_at")
    .get(timestamp, request.params.notificationId, user.id, Number(user.app_mode === 'creator')) as { read_at: string } | undefined;
  if (!row) return response.status(404).json({ error: 'Notification not found' });
  response.json({ readAt: row.read_at });
});

// Liked List (Sent, Received, Mutual)
api.get('/likes', (request, response) => {
  const user = auth(request);
  const sentRows = db.prepare(`
    SELECT u.*, l.kind AS like_kind, l.created_at AS liked_at
    FROM likes l
    JOIN users u ON u.id = l.liked_id
    WHERE l.user_id = ?
    ORDER BY l.created_at DESC
    LIMIT 100
  `).all(user.id) as (UserRow & { like_kind: 'like' | 'super'; liked_at: string })[];

  const receivedRows = db.prepare(`
    SELECT u.*, l.kind AS like_kind, l.created_at AS liked_at
    FROM likes l
    JOIN users u ON u.id = l.user_id
    WHERE l.liked_id = ?
    ORDER BY l.created_at DESC
    LIMIT 100
  `).all(user.id) as (UserRow & { like_kind: 'like' | 'super'; liked_at: string })[];

  const sentIds = new Set(sentRows.map((r) => r.id));
  const receivedIds = new Set(receivedRows.map((r) => r.id));

  const mapRow = (row: UserRow & { like_kind: 'like' | 'super'; liked_at: string }) => ({
    ...publicUser(row, user),
    online: isUserOnline(row.id),
    likeKind: row.like_kind,
    likedAt: row.liked_at,
    mutual: sentIds.has(row.id) && receivedIds.has(row.id),
  });

  const sent = sentRows.filter((row) => !isBlockedBetween(user.id, row.id)).map(mapRow);
  const received = receivedRows.filter((row) => !isBlockedBetween(user.id, row.id)).map(mapRow);
  const mutual = sent.filter((item) => item.mutual);

  response.json({ sent, received, mutual });
});

api.post('/likes/:likedId', (request, response) => {
  const body = parse(z.object({ kind: z.enum(['like', 'super']) }), request.body, response); if (!body) return;
  const user = auth(request); const liked = userById(request.params.likedId);
  if (!liked || liked.id === user.id) return response.status(404).json({ error: 'Person not found' });
  if (isBlockedBetween(user.id, liked.id)) return response.status(403).json({ error: 'Action unavailable' });
  if (body.kind === 'super' && !isPremium(user)) return response.status(402).json({ error: 'Premium required', code: 'PREMIUM_REQUIRED' });
  const previous = db.prepare('SELECT kind FROM likes WHERE user_id=? AND liked_id=?').get(user.id, liked.id) as { kind: string } | undefined;
  db.prepare(`INSERT INTO likes (user_id, liked_id, kind, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, liked_id) DO UPDATE SET kind=excluded.kind, created_at=excluded.created_at`).run(user.id, liked.id, body.kind, now());
  const mutual = Boolean(db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND liked_id = ?').get(liked.id, user.id));
  if (!previous || previous.kind !== body.kind) {
    createNotification(liked.id, mutual ? 'dating_mutual' : 'dating_like', mutual ? 'You have a mutual like!' : 'Someone liked you', `${user.name} ${body.kind === 'super' ? 'Super Liked' : 'liked'} you.`, user.id, user.id);
    if (mutual && !previous) createNotification(user.id, 'dating_mutual', 'You have a mutual like!', `You and ${liked.name} liked each other.`, liked.id, liked.id);
  }
  response.status(201).json({ liked: true, mutual });
});

api.delete('/likes/:likedId', (request, response) => {
  const user = auth(request);
  db.prepare('DELETE FROM likes WHERE user_id = ? AND liked_id = ?').run(user.id, request.params.likedId);
  publishToUser(request.params.likedId, { type: 'data.changed', at: now() });
  response.status(204).end();
});

// App Reviews & Feedback
api.get('/reviews/me', (request, response) => {
  const user = auth(request);
  const rows = db.prepare('SELECT * FROM reviews WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(user.id) as {
    id: string; rating: number; category: string; comment: string; created_at: string;
  }[];
  response.json({
    reviews: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      category: row.category,
      comment: row.comment,
      createdAt: row.created_at,
    })),
  });
});

api.post('/reviews', (request, response) => {
  const body = parse(z.object({
    rating: z.number().int().min(1).max(5),
    category: z.string().trim().min(2).max(60).default('App Experience'),
    comment: z.string().trim().max(1000).default(''),
  }), request.body, response);
  if (!body) return;
  const user = auth(request);
  const reviewId = id('rev');
  const createdAt = now();
  db.prepare('INSERT INTO reviews (id, user_id, rating, category, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(reviewId, user.id, body.rating, body.category, body.comment, createdAt);
  response.status(201).json({
    review: { id: reviewId, rating: body.rating, category: body.category, comment: body.comment, createdAt },
  });
});

api.post('/points/transfer', (request, response) => {
  const body = parse(z.object({ recipientId: z.string().min(1), amount: z.number().int().min(1).max(1000) }), request.body, response); if (!body) return;
  const sender = auth(request); const recipient = userById(body.recipientId);
  if (!recipient || recipient.id === sender.id) return response.status(404).json({ error: 'Recipient not found' });
  if (sender.points < body.amount) return response.status(409).json({ error: 'Insufficient points' });
  if (isBlockedBetween(sender.id, recipient.id)) return response.status(403).json({ error: 'Transfer unavailable' });
  db.transaction(() => {
    db.prepare('UPDATE users SET points=points-?, updated_at=? WHERE id=?').run(body.amount, now(), sender.id);
    db.prepare('UPDATE users SET points=points+?, updated_at=? WHERE id=?').run(body.amount, now(), recipient.id);
  })();
  publishToUser(recipient.id, { type: 'points.received', fromUser: publicUser(sender, recipient), amount: body.amount, at: now() });
  createNotification(recipient.id, 'points_received', 'Points received', `${sender.name} sent you ${body.amount} points.`, sender.id);
  response.json({ user: privateUser(refreshUser(sender.id)) });
});

api.get('/conversations', (request, response) => {
  const user = auth(request);
  const rows = db.prepare(`SELECT conversation_list.* FROM (
    SELECT c.*, CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END AS partner_id,
    (SELECT CASE WHEN m.one_view = 1 THEN CASE WHEN m.viewed_at IS NOT NULL THEN 'Opened' WHEN m.type='video' THEN 'Play' ELSE 'View' END WHEN m.type='video' THEN 'Video' ELSE m.text END FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
    (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_at,
    (SELECT COUNT(*) FROM messages m LEFT JOIN conversation_reads cr ON cr.conversation_id = c.id AND cr.user_id = ?
      WHERE m.conversation_id = c.id AND m.sender_id <> ? AND (cr.last_read_at IS NULL OR m.created_at > cr.last_read_at)) AS unread_count
    FROM conversations c WHERE c.created_at > ? AND (c.user_a = ? OR c.user_b = ?)
    ) AS conversation_list
    ORDER BY COALESCE(conversation_list.last_message_at, conversation_list.created_at) DESC`).all(user.id, user.id, user.id, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), user.id, user.id) as Record<string, unknown>[];
  response.json({ conversations: rows.map((row) => {
    const partner = userById(String(row.partner_id)) as UserRow;
    const createdAt = String(row.created_at);
    return { id: row.id, createdAt, callUnlocks: callUnlockStatus(createdAt, isPremium(user), user.id), partner: { ...publicUser(partner, user), online: isUserOnline(partner.id) }, lastMessage: row.last_message ?? null, updatedAt: row.last_message_at ?? row.created_at, unreadCount: Number(row.unread_count ?? 0), endedAt: row.ended_at };
  }) });
});

api.post('/conversations/:conversationId/read', (request, response) => {
  const user = auth(request);
  const conversation = db.prepare('SELECT id FROM conversations WHERE id=? AND created_at > ? AND (user_a=? OR user_b=?)')
    .get(request.params.conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), user.id, user.id);
  if (!conversation) return response.status(404).json({ error: 'Conversation not found' });
  db.prepare(`INSERT INTO conversation_reads (conversation_id, user_id, last_read_at) VALUES (?, ?, ?)
    ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_read_at=excluded.last_read_at`)
    .run(request.params.conversationId, user.id, now());
  response.json({ read: true });
});

api.post('/conversations', (request, response) => {
  const body = parse(z.object({ partnerId: z.string().min(1) }), request.body, response); if (!body) return;
  const user = auth(request); const partner = userById(body.partnerId);
  if (!partner || partner.id === user.id) return response.status(404).json({ error: 'Person not found' });
  if (isBlockedBetween(user.id, partner.id)) return response.status(403).json({ error: 'Conversation unavailable' });
  if (!db.prepare('SELECT 1 FROM friends WHERE user_id=? AND friend_id=? AND approved_at IS NOT NULL').get(user.id, partner.id)) return response.status(403).json({ error: 'Accept a friend request before starting a private chat' });
  const existing = db.prepare('SELECT id, created_at, ended_at FROM conversations WHERE created_at > ? AND ((user_a=? AND user_b=?) OR (user_a=? AND user_b=?)) ORDER BY created_at DESC LIMIT 1').get(new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), user.id, partner.id, partner.id, user.id) as { id: string; created_at: string; ended_at: string | null } | undefined;
  const conversationId = existing?.id ?? id('con');
  const createdAt = existing?.created_at ?? now();
  if (existing?.ended_at) db.prepare('UPDATE conversations SET ended_at = NULL WHERE id = ?').run(existing.id);
  if (!existing) db.prepare('INSERT INTO conversations (id, user_a, user_b, created_at) VALUES (?, ?, ?, ?)').run(conversationId, user.id, partner.id, createdAt);
  response.status(existing ? 200 : 201).json({ conversationId, createdAt, callUnlocks: callUnlockStatus(createdAt, isPremium(user), user.id), partner: publicUser(partner, user) });
});

api.get('/conversations/:conversationId/messages', (request, response) => {
  const user = auth(request);
  const conversation = db.prepare('SELECT created_at FROM conversations WHERE id=? AND created_at > ? AND (user_a=? OR user_b=?)').get(request.params.conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), user.id, user.id) as { created_at: string } | undefined;
  if (!conversation) return response.status(404).json({ error: 'Conversation not found' });
  const rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at ASC LIMIT 500').all(request.params.conversationId) as Record<string, unknown>[];
  response.json({
    conversationCreatedAt: conversation.created_at,
    callUnlocks: callUnlockStatus(conversation.created_at, isPremium(user), user.id),
    messages: rows.map(serializeMessage),
  });
});

api.post('/conversations/:conversationId/messages', (request, response) => {
  const body = parse(messageSchema, request.body, response); if (!body) return;
  try {
    const sender = auth(request); const result = createMessage(request.params.conversationId, sender, body.type, body.text, body.metadata, body.oneView);
    response.status(201).json({ message: result.message });
  } catch (error) {
    const statusCode = typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 500;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : 'Unable to send message' });
  }
});

api.post('/conversations/:conversationId/images', (request, response) => {
  const body = parse(z.object({ image: z.string().min(100).max(5_600_000), oneView: z.boolean().default(false) }), request.body, response);
  if (!body) return;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.image);
  if (!match) return response.status(400).json({ error: 'Unsupported image format' });
  const bytes = Buffer.from(match[2], 'base64');
  const signature = bytes.subarray(0, 12).toString('hex');
  const valid = match[1] === 'image/jpeg' ? signature.startsWith('ffd8ff') : match[1] === 'image/png' ? signature.startsWith('89504e470d0a1a0a') : signature.startsWith('52494646') && bytes.subarray(8, 12).toString() === 'WEBP';
  if (!valid || bytes.length > 4_000_000 || bytes.length < 32) return response.status(400).json({ error: 'Invalid image' });
  try {
    const result = createMessage(request.params.conversationId, auth(request), 'image', 'Photo', {}, body.oneView, { mime: match[1], bytes });
    response.status(201).json({ message: result.message });
  } catch (error) {
    const statusCode = typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 500;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : 'Unable to send image' });
  }
});

api.post('/conversations/:conversationId/videos', (request, response) => {
  const body = parse(z.object({ video: z.string().min(100).max(5_600_000), oneView: z.boolean().default(false) }), request.body, response);
  if (!body) return;
  const match = /^data:(video\/(?:mp4|quicktime|webm));base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.video);
  if (!match) return response.status(400).json({ error: 'Choose an MP4, MOV or WebM video' });
  const bytes = Buffer.from(match[2], 'base64');
  const valid = match[1] === 'video/webm' ? bytes.subarray(0, 4).toString('hex') === '1a45dfa3' : bytes.subarray(4, 8).toString() === 'ftyp';
  if (!valid || bytes.length < 32 || bytes.length > 4_000_000) return response.status(400).json({ error: 'Choose a video under 4 MB' });
  try {
    const result = createMessage(request.params.conversationId, auth(request), 'video', 'Video', {}, body.oneView, { mime: match[1], bytes });
    response.status(201).json({ message: result.message });
  } catch (error) {
    const statusCode = typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 500;
    response.status(statusCode).json({ error: error instanceof Error ? error.message : 'Unable to send video' });
  }
});

api.get('/conversations/:conversationId/messages/:messageId/video', (request, response) => {
  const viewer = auth(request);
  const row = db.prepare(`SELECT media.mime, media.bytes FROM message_media media JOIN messages m ON m.id=media.message_id
    JOIN conversations c ON c.id=m.conversation_id WHERE m.id=? AND m.conversation_id=? AND m.type='video' AND m.one_view=0
    AND c.created_at>? AND (c.user_a=? OR c.user_b=?)`).get(request.params.messageId, request.params.conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), viewer.id, viewer.id) as { mime: string; bytes: Buffer } | undefined;
  if (!row) return response.status(404).json({ error: 'Video unavailable' });
  response.setHeader('Cache-Control', 'private, no-store');
  response.json({ video: `data:${row.mime};base64,${row.bytes.toString('base64')}` });
});

api.get('/conversations/:conversationId/messages/:messageId/image', (request, response) => {
  const viewer = auth(request);
  const row = db.prepare(`SELECT media.mime, media.bytes FROM message_media media JOIN messages m ON m.id=media.message_id
    JOIN conversations c ON c.id=m.conversation_id WHERE m.id=? AND m.conversation_id=? AND m.one_view=0
    AND m.type='image' AND c.created_at>? AND (c.user_a=? OR c.user_b=?)`).get(request.params.messageId, request.params.conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), viewer.id, viewer.id) as { mime: string; bytes: Buffer } | undefined;
  if (!row) return response.status(404).json({ error: 'Image unavailable' });
  response.setHeader('Cache-Control', 'private, no-store');
  response.json({ image: `data:${row.mime};base64,${row.bytes.toString('base64')}` });
});

api.post('/conversations/:conversationId/messages/:messageId/view', (request, response) => {
  const viewer = auth(request);
  const reveal = db.transaction(() => {
    const row = db.prepare(`SELECT m.*, c.user_a, c.user_b FROM messages m JOIN conversations c ON c.id=m.conversation_id
      WHERE m.id=? AND m.conversation_id=? AND m.one_view=1 AND m.viewed_at IS NULL AND c.created_at > ?
      AND (c.user_a=? OR c.user_b=?) AND m.sender_id<>?`).get(request.params.messageId, request.params.conversationId, new Date(Date.now() - CHAT_LIFETIME_MS).toISOString(), viewer.id, viewer.id, viewer.id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const payload = db.prepare('SELECT text, metadata FROM one_view_payloads WHERE message_id=?').get(row.id) as { text: string; metadata: string } | undefined;
    if (!payload) return null;
    const media = db.prepare('SELECT mime, bytes FROM message_media WHERE message_id=?').get(row.id) as { mime: string; bytes: Buffer } | undefined;
    db.prepare('DELETE FROM one_view_payloads WHERE message_id=?').run(row.id);
    if (media) db.prepare('DELETE FROM message_media WHERE message_id=?').run(row.id);
    db.prepare('UPDATE messages SET viewed_at=? WHERE id=?').run(now(), row.id);
    const data = media ? `data:${media.mime};base64,${media.bytes.toString('base64')}` : null;
    return { text: payload.text, metadata: JSON.parse(payload.metadata), image: media?.mime.startsWith('image/') ? data : null, video: media?.mime.startsWith('video/') ? data : null, senderId: row.sender_id };
  })();
  if (!reveal) return response.status(410).json({ error: 'One View content is no longer available' });
  publishToUser(String(reveal.senderId), { type: 'message.viewed', conversationId: request.params.conversationId, messageId: request.params.messageId, at: now() });
  publishToUser(viewer.id, { type: 'message.viewed', conversationId: request.params.conversationId, messageId: request.params.messageId, at: now() });
  response.setHeader('Cache-Control', 'no-store');
  response.json({ text: reveal.text, metadata: reveal.metadata, image: reveal.image, video: reveal.video });
});

api.get('/reports/categories', (_request, response) => {
  response.json({ categories: REPORT_CATEGORIES });
});

api.post('/reports', (request, response) => {
  const body = parse(z.object({
    reportedId: z.string().min(1),
    conversationId: z.string().optional(),
    category: z.string().trim().min(2).max(100).optional(),
    reason: z.string().trim().min(2).max(200),
    details: z.string().trim().max(600).optional(),
    alsoBlock: z.boolean().optional(),
  }), request.body, response);
  if (!body) return;
  const reporter = auth(request);
  const category = body.category ?? body.reason;
  const timestamp = now();
  const reportId = id('rep');
  db.transaction(() => {
    db.prepare('INSERT INTO reports (id, reporter_id, reported_id, conversation_id, category, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(reportId, reporter.id, body.reportedId, body.conversationId ?? null, category, body.reason, body.details ?? '', timestamp);
    if (body.alsoBlock && body.reportedId !== reporter.id) {
      db.prepare('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(reporter.id, body.reportedId, timestamp);
      db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(reporter.id, body.reportedId, body.reportedId, reporter.id);
      db.prepare('DELETE FROM friend_requests WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)').run(reporter.id, body.reportedId, body.reportedId, reporter.id);
      db.prepare('UPDATE conversations SET ended_at = ? WHERE ended_at IS NULL AND ((user_a = ? AND user_b = ?) OR (user_a = ? AND user_b = ?))').run(timestamp, reporter.id, body.reportedId, body.reportedId, reporter.id);
    }
  })();
  response.status(201).json({ reported: true, reportId, blocked: Boolean(body.alsoBlock) });
});
