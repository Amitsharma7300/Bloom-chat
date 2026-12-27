import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { WebSocket } from 'ws';

const port = 6500 + Math.floor(Math.random() * 300);
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'bloom-features-e2e-'));
const billingSecret = crypto.randomBytes(32).toString('hex');
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['dist/index.js'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(port),
    DATA_DIR: dataDir,
    NODE_ENV: 'test',
    ENFORCE_CALL_WAIT: 'true',
    BILLING_WEBHOOK_SECRET: billingSecret,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

async function req(route, method = 'GET', body, headers = {}) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, payload };
}

function connectWs(token) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    const timeout = setTimeout(() => reject(new Error('WS timeout')), 5000);
    socket.once('open', () => { clearTimeout(timeout); resolve(socket); });
    socket.once('error', reject);
  });
}

function nextWsEvent(socket, predicate) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.off('message', handler); reject(new Error('WS event timeout')); }, 5000);
    const handler = (raw) => {
      const event = JSON.parse(raw.toString());
      if (!predicate(event)) return;
      clearTimeout(timeout);
      socket.off('message', handler);
      resolve(event);
    };
    socket.on('message', handler);
  });
}

let wsA;
let wsB;
let db;

try {
  let healthy = false;
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`${base}/health`)).ok) { healthy = true; break; } } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  ensure(healthy, 'Backend did not start');
  db = new Database(path.join(dataDir, 'bloom.sqlite'));

  // Create two users
  const userA = (await req('/api/v1/sessions', 'POST', { termsAccepted: true, gender: 'Man', name: 'Amit Test' })).payload;
  const userB = (await req('/api/v1/sessions', 'POST', { termsAccepted: true, gender: 'Woman', name: 'Priya Test' })).payload;
  const authA = { authorization: `Bearer ${userA.token}` };
  const authB = { authorization: `Bearer ${userB.token}` };

  // 1. Block & Unblock list
  ensure((await req(`/api/v1/blocks/${userB.user.id}`, 'POST', undefined, authA)).status === 204, 'Block failed');
  const blockedList = (await req('/api/v1/blocks', 'GET', undefined, authA)).payload;
  ensure(blockedList.blocked.length === 1 && blockedList.blocked[0].id === userB.user.id, 'Blocked user missing from /blocks');
  ensure((await req(`/api/v1/blocks/${userB.user.id}`, 'DELETE', undefined, authA)).status === 204, 'Unblock failed');
  ensure((await req('/api/v1/blocks', 'GET', undefined, authA)).payload.blocked.length === 0, 'Unblocked user still in /blocks');

  // 2. Location, Origin + Country Flag, Free (2-3 km) vs Premium (Exact) & Nearby
  const locA = (await req('/api/v1/me/location', 'PATCH', {
    latitude: 12.9716, longitude: 77.5946, city: 'Bengaluru', area: 'MG Road', country: 'India', countryCode: 'IN', locationConsent: true,
  }, authA)).payload.user;
  ensure(locA.originFlag === '🇮🇳' && locA.originCountry === 'India', 'Origin country flag not resolved for User A');

  const locB = (await req('/api/v1/me/location', 'PATCH', {
    latitude: 12.9352, longitude: 77.6245, city: 'Bengaluru', area: 'Koramangala', country: 'India', countryCode: 'IN', locationConsent: true,
  }, authB)).payload.user;
  ensure(locB.originFlag === '🇮🇳', 'Origin flag missing for User B');

  const freeProfileB = (await req(`/api/v1/users/${userB.user.id}/profile`, 'GET', undefined, authA)).payload.profile;
  ensure(freeProfileB.locationPrecision === 'approximate' && freeProfileB.exactArea === null, 'Free user should only see approximate 2-3 km location');
  ensure(locB.locationPrecision === 'exact' && locB.latitude === 12.9352 && locB.longitude === 77.6245, 'Own location must remain exact');
  ensure(freeProfileB.latitude !== locB.latitude && freeProfileB.longitude !== locB.longitude, 'Free viewer received the exact pin');
  ensure(!/2[-\u2013]3|\u00b1/.test(freeProfileB.locationLabel + freeProfileB.distanceLabel), 'Location labels disclose the offset');
  ensure(freeProfileB.originFlag === '🇮🇳' && freeProfileB.originCountry === 'India', 'Origin flag missing on profile');

  const nearbyFree = (await req('/api/v1/people/nearby?radiusKm=50', 'GET', undefined, authA)).payload;
  ensure(nearbyFree.people.some((p) => p.id === userB.user.id), 'User B should appear in Find People Nearby');

  // 3. Audio (3m) & Video (5m) Call Restrictions + Match History
  wsA = await connectWs(userA.token);
  wsB = await connectWs(userB.token);
  await req('/api/v1/matches', 'POST', { preference: 'Random' }, authB);
  const matchRes = (await req('/api/v1/matches', 'POST', { preference: 'Random', mode: 'Text' }, authA)).payload;
  ensure(Boolean(matchRes.conversationId), 'Match failed');

  // At t = 0s, Voice call must be locked
  const voiceLockedPromise = nextWsEvent(wsA, (e) => e.type === 'call.locked');
  wsA.send(JSON.stringify({ type: 'call.invite', conversationId: matchRes.conversationId, targetUserId: userB.user.id, payload: { callId: 'c1', mode: 'Voice' } }));
  const voiceLocked = await voiceLockedPromise;
  ensure(voiceLocked.mode === 'Voice' && voiceLocked.remainingSeconds > 0, 'Audio call was not locked before 1 minute');

  // Backdate conversation by 1m15s -> Audio unlocks, Video still locked
  db.prepare('UPDATE conversations SET created_at=? WHERE id=?').run(new Date(Date.now() - 75_000).toISOString(), matchRes.conversationId);
  const voiceRelayedPromise = nextWsEvent(wsB, (e) => e.type === 'call.invite' && e.payload?.callId === 'c2');
  wsA.send(JSON.stringify({ type: 'call.invite', conversationId: matchRes.conversationId, targetUserId: userB.user.id, payload: { callId: 'c2', mode: 'Voice' } }));
  ensure((await voiceRelayedPromise).payload.mode === 'Voice', 'Audio call did not unlock after 1 minute');

  const videoLockedPromise = nextWsEvent(wsA, (e) => e.type === 'call.locked' && e.mode === 'Video');
  wsA.send(JSON.stringify({ type: 'call.invite', conversationId: matchRes.conversationId, targetUserId: userB.user.id, payload: { callId: 'c3', mode: 'Video' } }));
  ensure((await videoLockedPromise).remainingSeconds > 0, 'Video call was not locked before 2 minutes');

  // A connected audio call must not bypass video's independent unlock via renegotiation.
  const videoSdp = { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendrecv\r\n' };
  for (const mode of ['Video', 'Voice']) {
    const upgradeLocked = nextWsEvent(wsA, e => e.type === 'call.locked' && e.action === 'renegotiation');
    wsA.send(JSON.stringify({ type: 'call.offer', conversationId: matchRes.conversationId, targetUserId: userB.user.id, payload: { callId: 'c2', mode, description: videoSdp } }));
    ensure((await upgradeLocked).remainingSeconds > 0, 'Voice-to-video bypassed the 2-minute timer');
  }
  const voiceStillWorks = nextWsEvent(wsB, e => e.type === 'call.offer' && e.payload?.mode === 'Voice');
  wsA.send(JSON.stringify({ type: 'call.offer', conversationId: matchRes.conversationId, targetUserId: userB.user.id, payload: { callId: 'c2', mode: 'Voice', description: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' } } }));
  ensure((await voiceStillWorks).payload.mode === 'Voice', 'Denied video upgrade interrupted audio signaling');

  // Backdate conversation by 2m15s -> Video unlocks
  db.prepare('UPDATE conversations SET created_at=? WHERE id=?').run(new Date(Date.now() - 135_000).toISOString(), matchRes.conversationId);
  const videoRelayedPromise = nextWsEvent(wsB, (e) => e.type === 'call.invite' && e.payload?.callId === 'c4');
  wsA.send(JSON.stringify({ type: 'call.invite', conversationId: matchRes.conversationId, targetUserId: userB.user.id, payload: { callId: 'c4', mode: 'Video' } }));
  ensure((await videoRelayedPromise).payload.mode === 'Video', 'Video call did not unlock after 2 minutes');

  await req(`/api/v1/matches/${matchRes.conversationId}/end`, 'POST', undefined, authA);

  // 4. Match History requires Premium; unlock Premium via webhook and verify both Match History + Exact Location
  const freeHistory = await req('/api/v1/matches/history', 'GET', undefined, authA);
  ensure(freeHistory.status === 402 && freeHistory.payload.code === 'PREMIUM_REQUIRED' && freeHistory.payload.totalMatches >= 1, 'Free user should not access Match History');

  const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  ensure((await req('/api/v1/billing/webhook', 'POST', {
    userId: userA.user.id, provider: 'test', plan: 'monthly', externalId: 'pro-e2e', status: 'active', expiresAt,
  }, { 'x-bloom-billing-secret': billingSecret })).status === 200, 'Premium upgrade failed');

  const proHistory = await req('/api/v1/matches/history', 'GET', undefined, authA);
  ensure(proHistory.status === 200 && proHistory.payload.history.length >= 1 && proHistory.payload.history[0].partner.id === userB.user.id, 'Premium Match History missing partner');

  // 4b. Active Premium subscriber can start Audio & Video calls immediately at t = 0s (no 3m/5m wait!)
  await req('/api/v1/matches', 'POST', { preference: 'Random' }, authB);
  const proMatch = (await req('/api/v1/matches', 'POST', { preference: 'Random', mode: 'Text' }, authA)).payload;
  ensure(proMatch.callUnlocks.audioUnlocked === true && proMatch.callUnlocks.videoUnlocked === true, 'Premium callUnlocks should unlock immediately');
  const proAudioRelayed = nextWsEvent(wsB, (e) => e.type === 'call.invite' && e.payload?.callId === 'pro-voice-0s');
  wsA.send(JSON.stringify({ type: 'call.invite', conversationId: proMatch.conversationId, targetUserId: userB.user.id, payload: { callId: 'pro-voice-0s', mode: 'Voice' } }));
  ensure((await proAudioRelayed).payload.mode === 'Voice', 'Premium user was blocked from immediate Audio call');
  const proVideoRelayed = nextWsEvent(wsB, (e) => e.type === 'call.invite' && e.payload?.callId === 'pro-video-0s');
  wsA.send(JSON.stringify({ type: 'call.invite', conversationId: proMatch.conversationId, targetUserId: userB.user.id, payload: { callId: 'pro-video-0s', mode: 'Video' } }));
  ensure((await proVideoRelayed).payload.mode === 'Video', 'Premium user was blocked from immediate Video call');
  const proVideoAnswer = nextWsEvent(wsA, e => e.type === 'call.answer' && e.payload?.callId === 'pro-video-0s');
  wsB.send(JSON.stringify({ type: 'call.answer', conversationId: proMatch.conversationId, targetUserId: userA.user.id, payload: { callId: 'pro-video-0s', mode: 'Video', description: { ...videoSdp, type: 'answer' } } }));
  ensure((await proVideoAnswer).payload.mode === 'Video', 'Free recipient cannot answer an authorized Premium video call');
  const unrelatedUpgrade = nextWsEvent(wsB, e => e.type === 'call.locked' && e.action === 'renegotiation');
  wsB.send(JSON.stringify({ type: 'call.offer', conversationId: proMatch.conversationId, targetUserId: userA.user.id, payload: { callId: 'different-call', mode: 'Video', description: videoSdp } }));
  ensure((await unrelatedUpgrade).remainingSeconds > 0, 'Video permission leaked into a different call');
  // Free user B in the same fresh conversation is still restricted until 3m/5m
  const freeBLocked = nextWsEvent(wsB, (e) => e.type === 'call.locked' && e.mode === 'Voice');
  wsB.send(JSON.stringify({ type: 'call.invite', conversationId: proMatch.conversationId, targetUserId: userA.user.id, payload: { callId: 'free-b-0s', mode: 'Voice' } }));
  ensure((await freeBLocked).remainingSeconds > 0, 'Free user should still face 3m audio call restriction');
  await req(`/api/v1/matches/${proMatch.conversationId}/end`, 'POST', undefined, authA);

  const proProfileB = (await req(`/api/v1/users/${userB.user.id}/profile`, 'GET', undefined, authA)).payload.profile;
  ensure(proProfileB.locationPrecision === 'exact' && proProfileB.exactArea === 'Koramangala', 'Premium viewer should see exact area with consent');

  // Revoking consent reverts even Premium viewer back to approximate
  await req('/api/v1/me/location', 'PATCH', { locationConsent: false }, authB);
  const noConsentProfileB = (await req(`/api/v1/users/${userB.user.id}/profile`, 'GET', undefined, authA)).payload.profile;
  ensure(noConsentProfileB.locationPrecision === 'approximate' && noConsentProfileB.exactArea === null, 'Exact location leaked despite consent off');

  // 5. General Mailbox & Separate Creator Mailbox
  ensure((await req('/api/v1/mail', 'POST', { recipientId: userB.user.id, subject: 'Hello', body: 'Nice chatting!', mailboxType: 'general' }, authA)).status === 201, 'General mail failed');
  ensure((await req('/api/v1/mail', 'POST', { recipientId: userB.user.id, subject: 'Collab', body: 'Creator test', mailboxType: 'creator' }, authA)).status === 400, 'Creator mail allowed for non-creator');

  // Promote User B to Creator and send Creator Mail
  db.prepare('UPDATE users SET is_creator=1 WHERE id=?').run(userB.user.id);
  ensure((await req('/api/v1/mail', 'POST', { recipientId: userB.user.id, subject: 'Hidden', body: 'Mode check', mailboxType: 'creator' }, authA)).status === 403, 'Creator mail visible outside Creator Mode');
  await req('/api/v1/me/mode', 'PATCH', { mode: 'creator' }, authA);
  await req('/api/v1/me/mode', 'PATCH', { mode: 'creator' }, authB);
  db.prepare('INSERT INTO coin_wallets(user_id,purchased_coins) VALUES (?,10) ON CONFLICT(user_id) DO UPDATE SET purchased_coins=purchased_coins+10').run(userA.user.id);
  const creatorMailRes = await req('/api/v1/mail', 'POST', { recipientId: userB.user.id, subject: 'Collab', body: 'For your creator inbox!', mailboxType: 'creator', expectedCost: 10 }, authA);
  ensure(creatorMailRes.status === 201, 'Creator mail failed for verified creator');

  await req('/api/v1/me/mode', 'PATCH', { mode: 'user' }, authB);
  ensure((await req('/api/v1/mail?mailbox=creator', 'GET', undefined, authB)).status === 403, 'Creator inbox accessible in User Mode');
  ensure(!(await req('/api/v1/notifications', 'GET', undefined, authB)).payload.notifications.some(n => n.kind === 'creator_mail'), 'Creator notification visible in User Mode');
  await req('/api/v1/notifications/read-all', 'PATCH', undefined, authB);
  await req('/api/v1/me/mode', 'PATCH', { mode: 'creator' }, authB);
  ensure((await req('/api/v1/notifications', 'GET', undefined, authB)).payload.notifications.some(n => n.kind === 'creator_mail' && !n.readAt), 'Hidden Creator notifications were silently marked read');
  const genInbox = (await req('/api/v1/mail?mailbox=general&folder=inbox', 'GET', undefined, authB)).payload;
  const creInbox = (await req('/api/v1/mail?mailbox=creator&folder=inbox', 'GET', undefined, authB)).payload;
  ensure(genInbox.mails.length === 1 && genInbox.mails[0].mailboxType === 'general' && genInbox.unreadGeneral === 1, 'General mailbox did not stay separate');
  ensure(creInbox.mails.length === 1 && creInbox.mails[0].mailboxType === 'creator' && creInbox.unreadCreator === 1, 'Creator mailbox did not stay separate');
  ensure((await req(`/api/v1/mail/${creInbox.mails[0].id}/read`, 'PATCH', undefined, authB)).status === 200, 'Mark mail read failed');
  ensure((await req('/api/v1/mail?mailbox=creator&folder=inbox', 'GET', undefined, authB)).payload.unreadCreator === 0, 'Creator unread count did not decrement');

  // 6. Daily Dating Cards
  const deckA = (await req('/api/v1/dating/cards', 'GET', undefined, authA)).payload;
  ensure(deckA.cards.some((c) => c.id === userB.user.id), 'User B missing from daily dating cards');
  ensure((await req(`/api/v1/dating/cards/${userB.user.id}/swipe`, 'POST', { action: 'like' }, authA)).payload.mutual === false, 'First swipe should not be mutual');
  ensure((await req(`/api/v1/dating/cards/${userA.user.id}/swipe`, 'POST', { action: 'like' }, authB)).payload.mutual === true, 'Reciprocal swipe should be mutual');
  const deckAfter = (await req('/api/v1/dating/cards', 'GET', undefined, authA)).payload;
  ensure(!deckAfter.cards.some((c) => c.id === userB.user.id), 'Swiped card remained in today deck');

  // 6b. Liked List & Reviews endpoints
  const likesA = (await req('/api/v1/likes', 'GET', undefined, authA)).payload;
  ensure(likesA.sent.some((p) => p.id === userB.user.id) && likesA.mutual.some((p) => p.id === userB.user.id), 'Liked list did not include mutual liked user');
  const reviewPost = await req('/api/v1/reviews', 'POST', { rating: 5, category: 'Calls & Audio', comment: 'Crystal clear Bluetooth call audio!' }, authA);
  ensure(reviewPost.status === 201 && reviewPost.payload.review.rating === 5, 'Review submission failed');
  const myReviews = (await req('/api/v1/reviews/me', 'GET', undefined, authA)).payload;
  ensure(myReviews.reviews.length >= 1 && myReviews.reviews[0].comment.includes('Bluetooth'), 'Reviews list did not persist submitted review');

  // 7. Coins, Vouchers & Real-Money Transactions
  const purchase = await req('/api/v1/coins/orders/sandbox-purchase', 'POST', { coins: 100, paymentMethod: 'upi' }, authA);
  ensure(purchase.status === 201 && purchase.payload.wallet.totalCoins === 100 && purchase.payload.wallet.monetaryValueRupees === 100, 'Sandbox coin purchase failed');

  const send10 = await req('/api/v1/coins/send', 'POST', {
    recipientId: userB.user.id, amount: 10, clientRequestId: crypto.randomUUID(), note: 'Great creator!',
  }, authA);
  ensure(send10.status === 200 && send10.payload.wallet.totalCoins === 90 && send10.payload.wallet.sentCount === 1, 'Sender balance/count wrong after 10 coin send');
  ensure(send10.payload.recipientWallet.totalCoins === 10 && send10.payload.recipientWallet.receivedCount === 1 && send10.payload.recipientWallet.totalCoinsReceived === 10, 'Recipient balance/count wrong after receiving 10 coins');

  const voucherCreated = await req('/api/v1/coins/vouchers/create', 'POST', { coins: 25, note: 'Trade voucher' }, authA);
  ensure(voucherCreated.status === 201 && voucherCreated.payload.wallet.totalCoins === 65, 'Voucher creation failed');
  const redeemed = await req('/api/v1/coins/vouchers/redeem', 'POST', { code: voucherCreated.payload.voucher.code }, authB);
  ensure(redeemed.status === 200 && redeemed.payload.wallet.totalCoins === 35, 'Voucher redemption failed');
  ensure((await req('/api/v1/coins/vouchers/redeem', 'POST', { code: voucherCreated.payload.voucher.code }, authB)).status === 409, 'Voucher could be redeemed twice');

  const cancelVoucher = await req('/api/v1/coins/vouchers/create', 'POST', { coins: 15 }, authA);
  ensure(cancelVoucher.payload.wallet.totalCoins === 50, 'Second voucher creation wrong');
  const cancelled = await req(`/api/v1/coins/vouchers/${cancelVoucher.payload.voucher.code}/cancel`, 'POST', undefined, authA);
  ensure(cancelled.status === 200 && cancelled.payload.wallet.totalCoins === 65, 'Voucher cancel refund wrong');

  // 7b. Free user B unlocks Direct Voice Call using 10 Coins (from 35 -> 25 Coins)
  const coinVoiceUnlock = await req('/api/v1/coins/unlock-direct-call', 'POST', { mode: 'Voice' }, authB);
  ensure(coinVoiceUnlock.status === 201 && coinVoiceUnlock.payload.unlocked && coinVoiceUnlock.payload.coinsSpent === 10 && coinVoiceUnlock.payload.wallet.totalCoins === 25, 'Direct Voice Coin unlock failed');

  // 8. Report User with all 8 categories + alsoBlock
  const cats = (await req('/api/v1/reports/categories', 'GET', undefined, authA)).payload.categories;
  ensure(cats.length === 8 && cats.includes('Sexual Harassment') && cats.includes('Underage User / Age Violation'), 'Missing report categories');
  const reportRes = await req('/api/v1/reports', 'POST', {
    reportedId: userB.user.id,
    category: 'Sexual Harassment',
    reason: 'Sexual Harassment',
    details: 'Test report',
    alsoBlock: true,
  }, authA);
  ensure(reportRes.status === 201 && reportRes.payload.reported && reportRes.payload.blocked, 'Report with alsoBlock failed');
  ensure((await req('/api/v1/blocks', 'GET', undefined, authA)).payload.blocked.some((b) => b.id === userB.user.id), 'alsoBlock did not add user to blocked list');

  // 9. Notifications
  const notifs = (await req('/api/v1/notifications', 'GET', undefined, authB)).payload;
  ensure(!notifs.notifications.some(n => n.kind === 'chat_message'), 'Chat message appeared in bell list');
  const bellCount = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND kind<>'chat_message' AND read_at IS NULL").get(userB.user.id).n;
  ensure(notifs.unreadCount === bellCount, 'Chat message counted in bell badge');
  const notice = notifs.notifications.find(n => n.kind === 'dating_like');
  ensure(Boolean(notice), 'Like notice missing');
  ensure((await req(`/api/v1/notifications/${notice.id}/read`, 'PATCH', undefined, authA)).status === 404, 'Other user marked a notice read');
  const readNotice = await req(`/api/v1/notifications/${notice.id}/read`, 'PATCH', undefined, authB);
  ensure(readNotice.status === 200 && readNotice.payload.readAt, 'Individual notification not marked read');
  ensure((await req(`/api/v1/notifications/${notice.id}/read`, 'PATCH', undefined, authB)).payload.readAt === readNotice.payload.readAt, 'Repeated opening changed read timestamp');
  ensure((await req('/api/v1/notifications', 'GET', undefined, authB)).payload.unreadCount === notifs.unreadCount - 1, 'Read badge did not decrement');
  ensure(notifs.unreadCount >= 3 && notifs.notifications.some((n) => n.kind === 'coins_received') && notifs.notifications.some((n) => n.kind === 'creator_mail'), 'Notifications missing expected events');
  ensure((await req('/api/v1/notifications/read-all', 'PATCH', undefined, authB)).status === 204, 'Mark all notifications read failed');
  ensure((await req('/api/v1/notifications', 'GET', undefined, authB)).payload.unreadCount === 0, 'Unread notifications did not clear');

  console.log(JSON.stringify({
    ok: true,
    blockUnblock: true,
    callTimers3m5m: true,
    nearbyAndLocationPrivacy: true,
    originCountryFlags: true,
    premiumMatchHistory: true,
    separateMailboxes: true,
    dailyDatingCards: true,
    reportCategories8: true,
    coinsVouchersTrading: true,
    notifications: true,
  }));
} finally {
  wsA?.close();
  wsB?.close();
  db?.close();
  server.kill('SIGTERM');
  await new Promise((resolve) => server.once('exit', resolve));
  await rm(dataDir, { recursive: true, force: true });
}
