import crypto from 'node:crypto';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db, id, now } from './database.js';
import { authorizeAdmin } from './advertising.js';
import type { AuthenticatedRequest } from './auth.js';
import { createNotification, isPremium, publicUser, type UserRow } from './domain.js';
import { createMessage, publishDirectoryChanged, publishToUser } from './realtime.js';

export const DIRECT_VOICE_CALL_COINS = 10;
export const DIRECT_VIDEO_CALL_COINS = 20;

type Application = { id: string; user_id: string; status: string; consent_at: string; selfie_encrypted: Buffer | null; otp_photo_encrypted: Buffer | null; selfie_result: string | null; otp_result: string | null; otp_hash: string | null; otp_encrypted: Buffer | null; otp_expires_at: string | null; otp_attempts: number; submitted_at: string | null; reviewed_at: string | null; reviewer_note: string | null; created_at: string; updated_at: string };
type Wallet = { user_id: string; purchased_coins: number; earned_coins: number };
type CoinConfig = { coin_name: string; rupees_per_coin: number; min_topup_rupees: number; min_withdrawal_coins: number; creator_share_percent: number };
const auth = (request: Request) => (request as AuthenticatedRequest).user;
const settings = () => db.prepare('SELECT * FROM coin_config WHERE id=1').get() as CoinConfig;
const application = (userId: string) => db.prepare('SELECT * FROM creator_applications WHERE user_id=? ORDER BY created_at DESC LIMIT 1').get(userId) as Application | undefined;
function wallet(userId: string) {
  db.prepare('INSERT OR IGNORE INTO coin_wallets (user_id) VALUES (?)').run(userId);
  return db.prepare('SELECT * FROM coin_wallets WHERE user_id=?').get(userId) as Wallet;
}
const approved = (userId: string) => {
  const userRow = db.prepare('SELECT is_creator FROM users WHERE id=?').get(userId) as { is_creator: number } | undefined;
  return Boolean(userRow?.is_creator) || application(userId)?.status === 'approved';
};
function safeApplication(row?: Application) {
  if (!row) return null;
  return { id: row.id, status: row.status, consentAt: row.consent_at, otpExpiresAt: row.otp_expires_at, submittedAt: row.submitted_at, reviewedAt: row.reviewed_at, reviewerNote: row.reviewer_note, selfieResult: row.selfie_result ? JSON.parse(row.selfie_result) : null, otpResult: row.otp_result ? JSON.parse(row.otp_result) : null };
}
function key() {
  const value = process.env.CREATOR_IMAGE_KEY;
  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) return null;
  return Buffer.from(value, 'hex');
}
function encrypt(bytes: Buffer) {
  const secret = key(); if (!secret) throw new Error('Creator photo encryption is not configured');
  const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', secret, iv);
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}
function decrypt(bytes: Buffer) {
  const secret = key(); if (!secret) throw new Error('Creator photo encryption is not configured');
  const cipher = crypto.createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(bytes.length - 16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]);
}
function photo(value: unknown) {
  if (typeof value !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value) || value.length > 5_500_000) return null;
  const bytes = Buffer.from(value.slice('data:image/jpeg;base64,'.length), 'base64');
  if (bytes.length < 15_000 || bytes.length > 4_000_000 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  return bytes;
}
function photoUnused(bytes: Buffer) { return !db.prepare('SELECT 1 FROM creator_photo_fingerprints WHERE digest=?').get(crypto.createHash('sha256').update(bytes).digest('hex')); }
function rememberPhoto(bytes: Buffer, applicationId: string) { db.prepare('INSERT INTO creator_photo_fingerprints (digest,application_id,created_at) VALUES (?,?,?)').run(crypto.createHash('sha256').update(bytes).digest('hex'), applicationId, now()); }
function readyForVerification() { return Boolean(key() && process.env.CREATOR_VERIFY_URL && process.env.CREATOR_VERIFY_TOKEN); }
async function verifyPhoto(step: 'selfie' | 'otp', bytes: Buffer, code?: string, originalSelfie?: Buffer) {
  const url = process.env.CREATOR_VERIFY_URL!;
  if (process.env.NODE_ENV === 'production' && !url.startsWith('https://')) throw new Error('Verification provider must use HTTPS');
  const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(25_000), headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.CREATOR_VERIFY_TOKEN}` }, body: JSON.stringify({ step, imageBase64: bytes.toString('base64'), referenceSelfieBase64: originalSelfie?.toString('base64'), expectedCode: code, requirements: { minFaceFrameFraction: 0.8, liveness: true, authenticity: true, sameFace: step === 'otp', handwrittenCode: step === 'otp' } }) });
  if (!response.ok) throw new Error('Verification provider is unavailable');
  const result = z.object({ faceDetected: z.boolean(), faceFrameFraction: z.number().min(0).max(1), livenessPassed: z.boolean(), authentic: z.boolean(), sameFace: z.boolean().optional(), handwrittenCode: z.string().optional(), faceAndCodeTogether: z.boolean().optional() }).parse(await response.json());
  const passed = result.faceDetected && result.faceFrameFraction >= 0.8 && result.livenessPassed && result.authentic && (step === 'selfie' || result.sameFace === true && result.faceAndCodeTogether === true && result.handwrittenCode === code);
  return { passed, result };
}
function record(userId: string, type: string, purchasedDelta: number, earnedDelta: number, relatedUserId: string | null, referenceId: string | null, note = '', monetaryPaise?: number) {
  const config = settings();
  const coinsMoved = Math.abs(purchasedDelta + earnedDelta);
  const paise = monetaryPaise ?? coinsMoved * config.rupees_per_coin * 100;
  db.prepare('INSERT INTO coin_transactions (id,user_id,type,purchased_delta,earned_delta,related_user_id,reference_id,note,monetary_paise,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id('ctx'), userId, type, purchasedDelta, earnedDelta, relatedUserId, referenceId, note, paise, now());
}
function adminEvent(entityType: string, entityId: string, action: string, note?: string) {
  db.prepare('INSERT INTO creator_admin_events (id,entity_type,entity_id,action,note,created_at) VALUES (?,?,?,?,?,?)').run(id('cae'), entityType, entityId, action, note ?? null, now());
}
export function purgeCreatorPhotos() {
  const reviewedCutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
  const abandonedCutoff = new Date(Date.now() - 7 * 86400_000).toISOString();
  db.transaction(() => {
    db.prepare("UPDATE creator_applications SET status='rejected',reviewer_note='Verification expired. Please retry.',reviewed_at=?,updated_at=? WHERE status IN ('selfie_required','otp_required') AND created_at<?").run(now(), now(), abandonedCutoff);
    db.prepare('UPDATE creator_applications SET selfie_encrypted=NULL, otp_photo_encrypted=NULL, otp_encrypted=NULL WHERE reviewed_at IS NOT NULL AND reviewed_at<?').run(reviewedCutoff);
  })();
}

function walletStats(userId: string) {
  const funds = wallet(userId);
  const config = settings();
  const totalCoins = funds.purchased_coins + funds.earned_coins;
  const counts = db.prepare(`
    SELECT
      COUNT(*) AS totalTransactions,
      SUM(CASE WHEN type='transfer_sent' THEN 1 ELSE 0 END) AS sentCount,
      SUM(CASE WHEN type='transfer_received' THEN 1 ELSE 0 END) AS receivedCount,
      COALESCE(SUM(CASE WHEN type='transfer_sent' THEN ABS(purchased_delta + earned_delta) ELSE 0 END), 0) AS totalCoinsSent,
      COALESCE(SUM(CASE WHEN type='transfer_received' THEN (purchased_delta + earned_delta) ELSE 0 END), 0) AS totalCoinsReceived
    FROM coin_transactions WHERE user_id=?
  `).get(userId) as { totalTransactions: number; sentCount: number | null; receivedCount: number | null; totalCoinsSent: number; totalCoinsReceived: number };
  return {
    purchasedCoins: funds.purchased_coins,
    earnedCoins: funds.earned_coins,
    totalCoins,
    eligibleCoins: approved(userId) ? funds.earned_coins : 0,
    monetaryValueRupees: totalCoins * config.rupees_per_coin,
    eligibleValueRupees: (approved(userId) ? funds.earned_coins : 0) * config.rupees_per_coin,
    sentCount: counts.sentCount ?? 0,
    receivedCount: counts.receivedCount ?? 0,
    totalTransactions: counts.totalTransactions ?? 0,
    totalCoinsSent: counts.totalCoinsSent ?? 0,
    totalCoinsReceived: counts.totalCoinsReceived ?? 0,
  };
}

function enrichedTransactions(userId: string) {
  return db.prepare(`
    SELECT
      t.id, t.type,
      t.purchased_delta AS purchasedDelta,
      t.earned_delta AS earnedDelta,
      (t.purchased_delta + t.earned_delta) AS netCoins,
      t.related_user_id AS relatedUserId,
      t.reference_id AS referenceId,
      t.note,
      t.monetary_paise AS monetaryPaise,
      t.created_at AS createdAt,
      u.name AS counterpartyName,
      u.bloom_id AS counterpartyBloomId
    FROM coin_transactions t
    LEFT JOIN users u ON u.id = t.related_user_id
    WHERE t.user_id=?
    ORDER BY t.created_at DESC LIMIT 100
  `).all(userId);
}

function userVouchers(userId: string) {
  return db.prepare(`
    SELECT
      v.code, v.coins, v.amount_paise AS amountPaise, v.status, v.note,
      v.created_at AS createdAt, v.redeemed_at AS redeemedAt,
      CASE WHEN v.creator_user_id = ? THEN 'created' ELSE 'redeemed' END AS relation,
      ru.name AS redeemedByName
    FROM coin_vouchers v
    LEFT JOIN users ru ON ru.id = v.redeemed_by
    WHERE v.creator_user_id = ? OR v.redeemed_by = ?
    ORDER BY v.created_at DESC LIMIT 50
  `).all(userId, userId, userId);
}

function executeCoinTransfer(sender: UserRow, recipient: UserRow, amount: number, clientRequestId: string, note = '') {
  let duplicate = false;
  let transferRef = '';
  const config = settings();
  const monetaryPaise = amount * config.rupees_per_coin * 100;
  db.transaction(() => {
    const old = db.prepare('SELECT recipient_id,amount,transfer_id FROM coin_transfer_requests WHERE user_id=? AND client_request_id=?').get(sender.id, clientRequestId) as { recipient_id: string; amount: number; transfer_id: string } | undefined;
    if (old) {
      if (old.recipient_id !== recipient.id || old.amount !== amount) throw new Error('Transfer request ID was already used');
      duplicate = true;
      transferRef = old.transfer_id;
      return;
    }
    const source = wallet(sender.id);
    wallet(recipient.id);
    if (source.purchased_coins + source.earned_coins < amount) throw new Error('Insufficient Coins');
    const spentEarned = Math.min(source.earned_coins, amount);
    const spentPurchased = amount - spentEarned;
    db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins-?,earned_coins=earned_coins-? WHERE user_id=?').run(spentPurchased, spentEarned, sender.id);
    const recipientEarned = approved(recipient.id) ? amount : 0;
    db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins+?,earned_coins=earned_coins+? WHERE user_id=?').run(amount - recipientEarned, recipientEarned, recipient.id);
    const ref = id('trf');
    transferRef = ref;
    db.prepare('INSERT INTO coin_transfer_requests (user_id,client_request_id,recipient_id,amount,transfer_id,created_at) VALUES (?,?,?,?,?,?)')
      .run(sender.id, clientRequestId, recipient.id, amount, ref, now());
    record(sender.id, 'transfer_sent', -spentPurchased, -spentEarned, recipient.id, ref, note, monetaryPaise);
    record(recipient.id, 'transfer_received', amount - recipientEarned, recipientEarned, sender.id, ref, note, monetaryPaise);
  })();

  if (!duplicate) {
    const recipientStats = walletStats(recipient.id);
    createNotification(
      recipient.id,
      'coins_received',
      `Received ${amount} ${config.coin_name}`,
      `${sender.name} sent you ${amount} ${config.coin_name} (₹${amount * config.rupees_per_coin})${note ? ` — "${note}"` : ''}.`,
      sender.id,
      transferRef
    );
    publishToUser(recipient.id, {
      type: 'coins.received',
      fromUser: publicUser(sender),
      amount,
      monetaryRupees: amount * config.rupees_per_coin,
      wallet: recipientStats,
      transferId: transferRef,
      at: now(),
    });
  }
  return { duplicate, transferId: transferRef, wallet: walletStats(sender.id), recipientWallet: walletStats(recipient.id) };
}

export const creatorApi = Router();
creatorApi.get('/overview', (request, response) => {
  const user = auth(request);
  const config = settings();
  response.setHeader('Cache-Control', 'private, no-store');
  response.json({
    application: safeApplication(application(user.id)),
    isCreator: approved(user.id),
    verificationAvailable: readyForVerification(),
    wallet: walletStats(user.id),
    config: { coinName: config.coin_name, rupeesPerCoin: config.rupees_per_coin, minTopupRupees: config.min_topup_rupees, minWithdrawalCoins: config.min_withdrawal_coins, creatorSharePercent: config.creator_share_percent },
    packages: db.prepare('SELECT * FROM coin_packages ORDER BY coins').all(),
    transactions: enrichedTransactions(user.id),
    withdrawals: db.prepare('SELECT id,coins,payout_paise AS payoutPaise,commission_paise AS commissionPaise,status,created_at AS createdAt,note FROM creator_withdrawals WHERE user_id=? ORDER BY created_at DESC').all(user.id),
    vouchers: userVouchers(user.id),
    sandboxEnabled: process.env.NODE_ENV !== 'production',
  });
});
creatorApi.post('/apply', (request, response) => {
  const user = auth(request);
  if (!user.age_confirmed || user.age < 18) return response.status(403).json({ error: 'Confirm your adult age in your profile before applying' });
  if (user.gender !== 'Man' && user.gender !== 'Woman') return response.status(403).json({ error: 'Creator applications are currently for registered men and women' });
  if (request.body?.biometricConsent !== true) return response.status(400).json({ error: 'Biometric photo consent is required' });
  if (!readyForVerification()) return response.status(503).json({ error: 'Creator identity verification is not configured yet' });
  const current = application(user.id);
  if (current && current.status !== 'rejected') return response.status(409).json({ error: 'An application already exists' });
  const timestamp = now(); const appId = id('crapp');
  db.prepare("INSERT INTO creator_applications (id,user_id,status,consent_at,created_at,updated_at) VALUES (?,?,'selfie_required',?,?,?)").run(appId, user.id, timestamp, timestamp, timestamp);
  response.status(201).json({ application: safeApplication(application(user.id)) });
});
creatorApi.post('/selfie', async (request, response) => {
  const user = auth(request); const current = application(user.id); const bytes = photo(request.body?.image);
  if (!current || current.status !== 'selfie_required') return response.status(409).json({ error: 'Start a creator application first' });
  if (!bytes || !photoUnused(bytes)) return response.status(400).json({ error: 'A new live JPEG photo is required' });
  if (!readyForVerification()) return response.status(503).json({ error: 'Verification service is unavailable' });
  try {
    const checked = await verifyPhoto('selfie', bytes);
    if (!checked.passed) return response.status(422).json({ error: 'Face framing or liveness check did not pass', result: checked.result });
    db.transaction(() => { rememberPhoto(bytes, current.id); db.prepare("UPDATE creator_applications SET selfie_encrypted=?,selfie_result=?,status='otp_required',updated_at=? WHERE id=?").run(encrypt(bytes), JSON.stringify(checked.result), now(), current.id); })();
    response.json({ application: safeApplication(application(user.id)) });
  } catch { response.status(503).json({ error: 'Could not complete secure face verification' }); }
});
creatorApi.post('/otp', (request, response) => {
  const user = auth(request); const current = application(user.id);
  if (!current || current.status !== 'otp_required') return response.status(409).json({ error: 'Complete selfie verification first' });
  if (!readyForVerification()) return response.status(503).json({ error: 'Verification service is unavailable' });
  const code = String(crypto.randomInt(1000, 10000)); const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  db.prepare('UPDATE creator_applications SET otp_hash=?,otp_encrypted=?,otp_expires_at=?,otp_attempts=0,updated_at=? WHERE id=?').run(crypto.createHash('sha256').update(`${current.id}:${code}`).digest('hex'), encrypt(Buffer.from(code)), expiresAt, now(), current.id);
  response.json({ code, expiresAt });
});
creatorApi.post('/otp-photo', async (request, response) => {
  const user = auth(request); const current = application(user.id); const bytes = photo(request.body?.image);
  if (!current || current.status !== 'otp_required' || !current.otp_hash || !current.otp_encrypted) return response.status(409).json({ error: 'Generate a verification code first' });
  if (Date.parse(current.otp_expires_at ?? '') <= Date.now() || current.otp_attempts >= 3) return response.status(410).json({ error: 'Code expired or used too many times. Generate a new code.' });
  if (!bytes || !photoUnused(bytes)) return response.status(400).json({ error: 'A new live JPEG photo is required' });
  if (!readyForVerification()) return response.status(503).json({ error: 'Verification service is unavailable' });
  const code = decrypt(current.otp_encrypted).toString('utf8');
  try {
    const checked = await verifyPhoto('otp', bytes, code, current.selfie_encrypted ? decrypt(current.selfie_encrypted) : undefined);
    db.prepare('UPDATE creator_applications SET otp_attempts=otp_attempts+1 WHERE id=?').run(current.id);
    if (!checked.passed) return response.status(422).json({ error: 'Handwritten code, face, or authenticity check failed', result: checked.result });
    db.transaction(() => { rememberPhoto(bytes, current.id); db.prepare("UPDATE creator_applications SET otp_photo_encrypted=?,otp_result=?,otp_hash=NULL,otp_expires_at=NULL,status='under_review',submitted_at=?,updated_at=? WHERE id=? AND status='otp_required'").run(encrypt(bytes), JSON.stringify(checked.result), now(), now(), current.id); })();
    response.json({ application: safeApplication(application(user.id)) });
  } catch { response.status(503).json({ error: 'Could not complete code-photo verification' }); }
});
creatorApi.post('/coins/transfer', (request, response) => {
  const body = z.object({ recipientBloomId: z.string().regex(/^BLOOM-[A-Z0-9]{6}$/), amount: z.number().int().min(1).max(100000), clientRequestId: z.string().min(16).max(80), note: z.string().trim().max(120).optional() }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid transfer' });
  const sender = auth(request);
  const realOnly = process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test' ? 'AND is_demo=0' : '';
  const recipient = db.prepare(`SELECT * FROM users WHERE bloom_id=? ${realOnly}`).get(body.data.recipientBloomId) as UserRow | undefined;
  if (!recipient || recipient.id === sender.id) return response.status(404).json({ error: 'Recipient not found' });
  try {
    const outcome = executeCoinTransfer(sender, recipient, body.data.amount, body.data.clientRequestId, body.data.note ?? '');
    response.json({ wallet: outcome.wallet, recipientWallet: outcome.recipientWallet, transferId: outcome.transferId, duplicate: outcome.duplicate });
  } catch (error) {
    return response.status(409).json({ error: error instanceof Error ? error.message : 'Transfer failed' });
  }
});
creatorApi.post('/withdrawals', (request, response) => {
  const body = z.object({ coins: z.number().int().positive().max(1000000), clientRequestId: z.string().min(16).max(80) }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid withdrawal' });
  const user = auth(request); if (!user.age_confirmed || user.age < 18) return response.status(403).json({ error: 'Confirm your adult age in your profile before requesting payouts' }); if (!approved(user.id)) return response.status(403).json({ error: 'Admin creator approval is required' });
  const previous = db.prepare('SELECT id,coins,payout_paise,commission_paise FROM creator_withdrawals WHERE user_id=? AND client_request_id=?').get(user.id, body.data.clientRequestId) as { id: string; coins: number; payout_paise: number; commission_paise: number } | undefined;
  if (previous) return previous.coins === body.data.coins ? response.json({ requested: true, duplicate: true, payoutPaise: previous.payout_paise, commissionPaise: previous.commission_paise }) : response.status(409).json({ error: 'Withdrawal request ID was already used' });
  const config = settings(); if (body.data.coins < config.min_withdrawal_coins) return response.status(400).json({ error: `Minimum withdrawal is ${config.min_withdrawal_coins} Coins` });
  const grossPaise = body.data.coins * config.rupees_per_coin * 100;
  const payoutPaise = Math.floor(grossPaise * config.creator_share_percent / 100); const commissionPaise = grossPaise - payoutPaise;
  try { db.transaction(() => {
    wallet(user.id);
    const taken = db.prepare('UPDATE coin_wallets SET earned_coins=earned_coins-? WHERE user_id=? AND earned_coins>=?').run(body.data.coins, user.id, body.data.coins);
    if (!taken.changes) throw new Error('Insufficient eligible Coins');
    const withdrawalId = id('wd'); db.prepare('INSERT INTO creator_withdrawals (id,user_id,coins,payout_paise,commission_paise,client_request_id,created_at) VALUES (?,?,?,?,?,?,?)').run(withdrawalId, user.id, body.data.coins, payoutPaise, commissionPaise, body.data.clientRequestId, now());
    record(user.id, 'withdrawal_hold', 0, -body.data.coins, null, withdrawalId, 'Creator payout hold', grossPaise);
  })(); } catch (error) { return response.status(409).json({ error: error instanceof Error ? error.message : 'Withdrawal failed' }); }
  response.status(201).json({ requested: true, payoutPaise, commissionPaise });
});
creatorApi.post('/coins/orders', (request, response) => {
  const body = z.object({ coins: z.number().int(), platform: z.enum(['android', 'ios']) }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid package' });
  const config = settings(); const pack = db.prepare('SELECT * FROM coin_packages WHERE coins=? AND enabled=1').get(body.data.coins) as { android_product_id: string; ios_product_id: string } | undefined;
  const productId = body.data.platform === 'android' ? pack?.android_product_id : pack?.ios_product_id;
  if (!productId || !process.env.COIN_BILLING_WEBHOOK_SECRET) return response.status(503).json({ error: 'Store coin purchases are not configured yet' });
  const amountRupees = body.data.coins * config.rupees_per_coin;
  if (amountRupees < config.min_topup_rupees) return response.status(400).json({ error: 'Below minimum top-up' });
  const orderId = id('cord'); db.prepare('INSERT INTO coin_orders (id,user_id,platform,package_coins,amount_rupees,product_id,created_at) VALUES (?,?,?,?,?,?,?)').run(orderId, auth(request).id, body.data.platform, body.data.coins, amountRupees, productId, now());
  response.status(201).json({ orderId, productId, amountRupees, status: 'pending' });
});

// Unified Coins, Vouchers & Trading API (authenticated)
export const coinsApi = Router();

coinsApi.get('/wallet', (request, response) => {
  const user = auth(request);
  const config = settings();
  response.setHeader('Cache-Control', 'private, no-store');
  response.json({
    isCreator: approved(user.id),
    wallet: walletStats(user.id),
    config: { coinName: config.coin_name, rupeesPerCoin: config.rupees_per_coin, minTopupRupees: config.min_topup_rupees, minWithdrawalCoins: config.min_withdrawal_coins, creatorSharePercent: config.creator_share_percent },
    packages: db.prepare('SELECT * FROM coin_packages ORDER BY coins').all(),
    transactions: enrichedTransactions(user.id),
    vouchers: userVouchers(user.id),
    orders: db.prepare('SELECT id,platform,package_coins AS packageCoins,amount_rupees AS amountRupees,status,created_at AS createdAt,credited_at AS creditedAt FROM coin_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 30').all(user.id),
    sandboxEnabled: process.env.NODE_ENV !== 'production',
  });
});

coinsApi.post('/send', (request, response) => {
  const body = z.object({
    recipientId: z.string().min(1).optional(),
    recipientBloomId: z.string().regex(/^BLOOM-[A-Z0-9]{6}$/).optional(),
    amount: z.number().int().min(1).max(100000),
    clientRequestId: z.string().min(16).max(80),
    note: z.string().trim().max(120).optional(),
    conversationId: z.string().min(1).optional(),
  }).refine((v) => Boolean(v.recipientId || v.recipientBloomId), { message: 'Recipient required' }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid coin transfer request' });
  const sender = auth(request);
  const realOnly = process.env.NODE_ENV === 'production' ? 'AND is_demo=0' : '';
  const recipient = body.data.recipientId
    ? db.prepare(`SELECT * FROM users WHERE id=? ${realOnly}`).get(body.data.recipientId) as UserRow | undefined
    : db.prepare(`SELECT * FROM users WHERE bloom_id=? ${realOnly}`).get(body.data.recipientBloomId!) as UserRow | undefined;
  if (!recipient || recipient.id === sender.id) return response.status(404).json({ error: 'Recipient not found' });
  const blocked = db.prepare('SELECT 1 FROM blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)').get(sender.id, recipient.id, recipient.id, sender.id);
  if (blocked) return response.status(403).json({ error: 'Cannot send Coins to a blocked user' });
  try {
    const outcome = executeCoinTransfer(sender, recipient, body.data.amount, body.data.clientRequestId, body.data.note ?? '');
    if (!outcome.duplicate && body.data.conversationId) {
      const config = settings();
      try {
        createMessage(body.data.conversationId, sender, 'points', `🪙 Sent ${body.data.amount} ${config.coin_name} (₹${body.data.amount * config.rupees_per_coin})${body.data.note ? ` · ${body.data.note}` : ''}`, { coins: body.data.amount, rupees: body.data.amount * config.rupees_per_coin, transferId: outcome.transferId });
      } catch { /* ignore if conversation closed */ }
    }
    response.json({ wallet: outcome.wallet, recipientWallet: outcome.recipientWallet, transferId: outcome.transferId, duplicate: outcome.duplicate });
  } catch (error) {
    return response.status(409).json({ error: error instanceof Error ? error.message : 'Coin transfer failed' });
  }
});

coinsApi.post('/vouchers/create', (request, response) => {
  const body = z.object({ coins: z.number().int().min(10).max(50000), note: z.string().trim().max(100).optional() }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Voucher amount must be between 10 and 50,000 Coins' });
  const user = auth(request);
  const config = settings();
  const amountPaise = body.data.coins * config.rupees_per_coin * 100;
  const code = `BLOOM-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  try {
    db.transaction(() => {
      const source = wallet(user.id);
      if (source.purchased_coins + source.earned_coins < body.data.coins) throw new Error('Insufficient Coins to create voucher');
      const spentEarned = Math.min(source.earned_coins, body.data.coins);
      const spentPurchased = body.data.coins - spentEarned;
      db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins-?,earned_coins=earned_coins-? WHERE user_id=?').run(spentPurchased, spentEarned, user.id);
      db.prepare('INSERT INTO coin_vouchers (code,creator_user_id,coins,amount_paise,status,note,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(code, user.id, body.data.coins, amountPaise, 'active', body.data.note ?? '', now());
      record(user.id, 'voucher_created', -spentPurchased, -spentEarned, null, code, body.data.note || `Created voucher ${code}`, amountPaise);
    })();
  } catch (error) {
    return response.status(409).json({ error: error instanceof Error ? error.message : 'Could not create voucher' });
  }
  response.status(201).json({ voucher: { code, coins: body.data.coins, amountRupees: body.data.coins * config.rupees_per_coin, status: 'active', note: body.data.note ?? '' }, wallet: walletStats(user.id) });
});

coinsApi.post('/vouchers/redeem', (request, response) => {
  const body = z.object({ code: z.string().trim().min(5).max(40) }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Enter a valid voucher code' });
  const user = auth(request);
  const code = body.data.code.toUpperCase();
  const config = settings();
  let redeemedCoins = 0;
  try {
    db.transaction(() => {
      const voucher = db.prepare('SELECT * FROM coin_vouchers WHERE code=?').get(code) as { code: string; creator_user_id: string | null; coins: number; amount_paise: number; status: string; note: string } | undefined;
      if (!voucher) throw new Error('Voucher code not found');
      if (voucher.status !== 'active') throw new Error('This voucher has already been redeemed or cancelled');
      const updated = db.prepare("UPDATE coin_vouchers SET status='redeemed',redeemed_by=?,redeemed_at=? WHERE code=? AND status='active'").run(user.id, now(), code);
      if (!updated.changes) throw new Error('Voucher is no longer available');
      wallet(user.id);
      const isCreatorRecipient = approved(user.id) && voucher.creator_user_id && voucher.creator_user_id !== user.id;
      const earnedCredit = isCreatorRecipient ? voucher.coins : 0;
      const purchasedCredit = voucher.coins - earnedCredit;
      db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins+?,earned_coins=earned_coins+? WHERE user_id=?').run(purchasedCredit, earnedCredit, user.id);
      record(user.id, 'voucher_redeemed', purchasedCredit, earnedCredit, voucher.creator_user_id, code, voucher.note || `Redeemed voucher ${code}`, voucher.amount_paise);
      redeemedCoins = voucher.coins;
    })();
  } catch (error) {
    return response.status(409).json({ error: error instanceof Error ? error.message : 'Could not redeem voucher' });
  }
  response.json({ redeemed: true, code, coins: redeemedCoins, amountRupees: redeemedCoins * config.rupees_per_coin, wallet: walletStats(user.id) });
});

coinsApi.post('/vouchers/:code/cancel', (request, response) => {
  const user = auth(request);
  const code = request.params.code.trim().toUpperCase();
  try {
    db.transaction(() => {
      const voucher = db.prepare('SELECT * FROM coin_vouchers WHERE code=? AND creator_user_id=?').get(code, user.id) as { code: string; coins: number; amount_paise: number; status: string } | undefined;
      if (!voucher) throw new Error('Voucher not found');
      if (voucher.status !== 'active') throw new Error('Only active vouchers can be cancelled');
      db.prepare("UPDATE coin_vouchers SET status='cancelled' WHERE code=? AND status='active'").run(code);
      wallet(user.id);
      db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins+? WHERE user_id=?').run(voucher.coins, user.id);
      record(user.id, 'voucher_cancelled', voucher.coins, 0, null, code, `Cancelled voucher ${code}`, voucher.amount_paise);
    })();
  } catch (error) {
    return response.status(409).json({ error: error instanceof Error ? error.message : 'Could not cancel voucher' });
  }
  response.json({ cancelled: true, wallet: walletStats(user.id) });
});

// Direct Voice / Video call unlock using Coins (or free for active Premium subscribers)
coinsApi.post('/unlock-direct-call', (request, response) => {
  const body = z.object({ mode: z.enum(['Voice', 'Video']) }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Choose Voice or Video call mode' });
  const user = auth(request);
  const mode = body.data.mode;
  const requiredCoins = mode === 'Video' ? DIRECT_VIDEO_CALL_COINS : DIRECT_VOICE_CALL_COINS;

  if (isPremium(user)) {
    return response.json({
      unlocked: true,
      mode,
      coinsSpent: 0,
      via: 'premium',
      wallet: walletStats(user.id),
    });
  }

  const config = settings();
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const unlockId = id('dcu');
  try {
    db.transaction(() => {
      const source = wallet(user.id);
      const available = source.purchased_coins + source.earned_coins;
      if (available < requiredCoins) {
        throw Object.assign(
          new Error(`Direct ${mode} Call requires ${requiredCoins} Coins (you have ${available}) or Bloom Premium.`),
          { statusCode: 402, available }
        );
      }
      const spentEarned = Math.min(source.earned_coins, requiredCoins);
      const spentPurchased = requiredCoins - spentEarned;
      db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins-?,earned_coins=earned_coins-? WHERE user_id=?')
        .run(spentPurchased, spentEarned, user.id);
      db.prepare('INSERT INTO direct_call_unlocks (id,user_id,mode,coins_spent,expires_at,created_at) VALUES (?,?,?,?,?,?)')
        .run(unlockId, user.id, mode, requiredCoins, expiresAt, now());
      record(
        user.id,
        'call_unlock',
        -spentPurchased,
        -spentEarned,
        null,
        unlockId,
        `Direct ${mode} Call unlock (${requiredCoins} Coins)`,
        requiredCoins * config.rupees_per_coin * 100
      );
    })();
  } catch (error) {
    const status = typeof error === 'object' && error && 'statusCode' in error ? Number((error as { statusCode: number }).statusCode) : 409;
    return response.status(status).json({
      error: error instanceof Error ? error.message : 'Could not unlock direct call',
      code: status === 402 ? 'INSUFFICIENT_COINS' : 'CALL_UNLOCK_FAILED',
      requiredCoins,
    });
  }

  response.status(201).json({
    unlocked: true,
    unlockId,
    mode,
    coinsSpent: requiredCoins,
    via: 'coins',
    expiresAt,
    wallet: walletStats(user.id),
  });
});

// Dev/sandbox checkout for testing real-money coin purchases outside production
coinsApi.post('/orders/sandbox-purchase', (request, response) => {
  if (process.env.NODE_ENV === 'production') return response.status(403).json({ error: 'Sandbox purchases are disabled in production. Use verified store billing.' });
  const body = z.object({ coins: z.number().int().min(50).max(10000), paymentMethod: z.enum(['upi', 'card', 'play_store', 'apple_pay']).default('upi') }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Choose a valid Coin package (minimum 50 Coins)' });
  const user = auth(request);
  const config = settings();
  const amountRupees = body.data.coins * config.rupees_per_coin;
  const orderId = id('cord');
  const providerTxId = `sandbox_${body.data.paymentMethod}_${crypto.randomBytes(6).toString('hex')}`;
  const timestamp = now();
  db.transaction(() => {
    db.prepare("INSERT INTO coin_orders (id,user_id,platform,package_coins,amount_rupees,product_id,provider_transaction_id,status,created_at,credited_at) VALUES (?,?,'android',?,?,?,?, 'credited', ?, ?)")
      .run(orderId, user.id, body.data.coins, amountRupees, `bloom_coins_${body.data.coins}`, providerTxId, timestamp, timestamp);
    wallet(user.id);
    db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins+? WHERE user_id=?').run(body.data.coins, user.id);
    record(user.id, 'purchase', body.data.coins, 0, null, orderId, `Purchased ${body.data.coins} Coins (₹${amountRupees} via ${body.data.paymentMethod.toUpperCase()})`, amountRupees * 100);
  })();
  response.status(201).json({ orderId, coins: body.data.coins, amountRupees, status: 'credited', wallet: walletStats(user.id) });
});

export const coinBillingApi = Router();
coinBillingApi.post('/confirm', (request, response) => {
  const secret = process.env.COIN_BILLING_WEBHOOK_SECRET;
  const supplied = request.header('x-bloom-coin-billing-secret') ?? '';
  if (!secret || secret.length < 32 || Buffer.byteLength(secret) !== Buffer.byteLength(supplied) || !crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(supplied))) return response.status(401).json({ error: 'Invalid billing signature' });
  const body = z.object({ orderId: z.string().min(1), providerTransactionId: z.string().min(5).max(150), productId: z.string().min(2), platform: z.enum(['android', 'ios']) }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid purchase confirmation' });
  const order = db.prepare('SELECT * FROM coin_orders WHERE id=?').get(body.data.orderId) as { user_id: string; platform: string; product_id: string; package_coins: number; amount_rupees: number; status: string } | undefined;
  if (!order || order.platform !== body.data.platform || order.product_id !== body.data.productId) return response.status(404).json({ error: 'Order mismatch' });
  if (order.status === 'credited') return response.json({ received: true, duplicate: true });
  try { db.transaction(() => {
    const changed = db.prepare("UPDATE coin_orders SET status='credited',provider_transaction_id=?,credited_at=? WHERE id=? AND status='pending'").run(body.data.providerTransactionId, now(), body.data.orderId);
    if (!changed.changes) throw new Error('Order is no longer pending');
    wallet(order.user_id); db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins+? WHERE user_id=?').run(order.package_coins, order.user_id);
    record(order.user_id, 'purchase', order.package_coins, 0, null, body.data.orderId, `Store purchase (${order.package_coins} Coins)`, order.amount_rupees * 100);
  })(); } catch { return response.status(409).json({ error: 'Duplicate transaction or invalid order' }); }
  createNotification(order.user_id, 'purchase_confirmed', 'Coin purchase confirmed', `${order.package_coins} Coins have been added to your wallet.`, null, body.data.orderId);
  response.json({ received: true });
});

export const adminCreatorApi = Router();
adminCreatorApi.use(authorizeAdmin);
adminCreatorApi.get('/summary', (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json({ config: settings(), packages: db.prepare('SELECT * FROM coin_packages ORDER BY coins').all(), applications: db.prepare("SELECT a.id,a.user_id,u.name,u.bloom_id,u.gender,a.status,a.selfie_result,a.otp_result,a.submitted_at,a.reviewed_at,a.reviewer_note FROM creator_applications a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 100").all(), withdrawals: db.prepare('SELECT w.*,u.name,u.bloom_id FROM creator_withdrawals w JOIN users u ON u.id=w.user_id ORDER BY w.created_at DESC LIMIT 100').all(), wallets: db.prepare('SELECT w.*,u.name,u.bloom_id FROM coin_wallets w JOIN users u ON u.id=w.user_id ORDER BY u.name LIMIT 200').all(), transactions: db.prepare('SELECT * FROM coin_transactions ORDER BY created_at DESC LIMIT 200').all(), audit: db.prepare('SELECT * FROM creator_admin_events ORDER BY created_at DESC LIMIT 200').all(), stats: { purchased: (db.prepare("SELECT COALESCE(SUM(purchased_delta),0) AS n FROM coin_transactions WHERE type='purchase'").get() as { n: number }).n, transferred: (db.prepare("SELECT COALESCE(SUM(-purchased_delta-earned_delta),0) AS n FROM coin_transactions WHERE type='transfer_sent'").get() as { n: number }).n, earned: (db.prepare("SELECT COALESCE(SUM(earned_delta),0) AS n FROM coin_transactions WHERE type='transfer_received'").get() as { n: number }).n, pendingWithdrawals: (db.prepare("SELECT COUNT(*) AS n FROM creator_withdrawals WHERE status='pending'").get() as { n: number }).n, paidCommissionPaise: (db.prepare("SELECT COALESCE(SUM(commission_paise),0) AS n FROM creator_withdrawals WHERE status='paid'").get() as { n: number }).n } });
});

type AdminVoucher = { code: string; coins: number; amount_paise: number; status: string; redeemed_by: string | null; creator_user_id: string | null };

// Administrative gifts are immediately redeemed to the specified account.
// They never debit another member, create a fake purchase, or expose an active
// bearer code that could be redeemed by someone else.
adminCreatorApi.post('/vouchers/grant', (request, response) => {
  const body = z.object({
    recipientBloomId: z.string().trim().toUpperCase().regex(/^(?:BLOOM-)?\d{6}$/).transform(value => value.startsWith('BLOOM-') ? value : 'BLOOM-' + value),
    amountRupees: z.number().int().min(1).max(100000),
    requestId: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_-]+$/),
    note: z.string().trim().max(100).default('Administrative voucher credit'),
  }).strict().safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Provide a valid Bloom ID, rupee amount and unique request ID' });
  const recipient = db.prepare('SELECT id,bloom_id FROM users WHERE bloom_id=? AND is_demo=0').get(body.data.recipientBloomId) as { id: string; bloom_id: string } | undefined;
  if (!recipient) return response.status(404).json({ error: 'Bloom ID not found' });
  const amountPaise = body.data.amountRupees * 100;
  const code = 'BLOOM-ADMIN-' + crypto.createHash('sha256').update(body.data.requestId).digest('hex').slice(0, 20).toUpperCase();
  const matchingGrant = (voucher: AdminVoucher | undefined) => {
    if (!voucher || voucher.creator_user_id !== null || voucher.status !== 'redeemed' || voucher.redeemed_by !== recipient.id || voucher.amount_paise !== amountPaise) {
      throw new Error('Request ID already used for a different voucher grant');
    }
    return { voucher, duplicate: true };
  };
  try {
    const outcome = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM coin_vouchers WHERE code=?').get(code) as AdminVoucher | undefined;
      if (existing) return matchingGrant(existing);
      const rate = settings().rupees_per_coin;
      if (!Number.isSafeInteger(rate) || rate < 1 || body.data.amountRupees % rate !== 0) throw new Error('Rupee amount must convert to a whole number of Coins at the current rate');
      const coins = body.data.amountRupees / rate;
      const timestamp = now();
      // The unique voucher code also serializes identical requests from
      // different server instances; the losing insert must never credit again.
      const inserted = db.prepare("INSERT OR IGNORE INTO coin_vouchers (code,creator_user_id,coins,amount_paise,status,redeemed_by,note,created_at,redeemed_at) VALUES (?,NULL,?,?,'redeemed',?,?,?,?)")
        .run(code, coins, amountPaise, recipient.id, body.data.note, timestamp, timestamp);
      if (!inserted.changes) return matchingGrant(db.prepare('SELECT * FROM coin_vouchers WHERE code=?').get(code) as AdminVoucher | undefined);
      wallet(recipient.id);
      db.prepare('UPDATE coin_wallets SET purchased_coins=purchased_coins+? WHERE user_id=?').run(coins, recipient.id);
      record(recipient.id, 'voucher_redeemed', coins, 0, null, code, body.data.note, amountPaise);
      adminEvent('voucher', code, 'grant', JSON.stringify({ requestId: body.data.requestId, recipientBloomId: recipient.bloom_id, amountRupees: body.data.amountRupees, coins }));
      return { voucher: { code, coins, amount_paise: amountPaise, status: 'redeemed', redeemed_by: recipient.id, creator_user_id: null } as AdminVoucher, duplicate: false };
    }).immediate();
    publishToUser(recipient.id, { type: 'data.changed', at: now() });
    return response.status(outcome.duplicate ? 200 : 201).json({
      recipientBloomId: recipient.bloom_id,
      duplicate: outcome.duplicate,
      voucher: { code: outcome.voucher.code, coins: outcome.voucher.coins, amountRupees: outcome.voucher.amount_paise / 100, status: outcome.voucher.status },
      wallet: walletStats(recipient.id),
    });
  } catch (error) {
    return response.status(409).json({ error: error instanceof Error ? error.message : 'Voucher credit failed' });
  }
});

adminCreatorApi.get('/applications/:id/photo/:step', (request, response) => {
  const row = db.prepare('SELECT selfie_encrypted,otp_photo_encrypted FROM creator_applications WHERE id=?').get(request.params.id) as Pick<Application, 'selfie_encrypted' | 'otp_photo_encrypted'> | undefined;
  const bytes = request.params.step === 'selfie' ? row?.selfie_encrypted : request.params.step === 'otp' ? row?.otp_photo_encrypted : null;
  if (!bytes) return response.status(404).json({ error: 'Photo unavailable or removed by retention policy' });
  try { const image = decrypt(bytes); adminEvent('application', request.params.id, `view_${request.params.step}`); response.setHeader('Cache-Control', 'no-store'); response.type('jpeg').send(image); } catch { response.status(503).json({ error: 'Could not decrypt photo' }); }
});
adminCreatorApi.get('/applications/:id/code', (request, response) => {
  const row = db.prepare('SELECT otp_encrypted FROM creator_applications WHERE id=?').get(request.params.id) as { otp_encrypted: Buffer | null } | undefined;
  if (!row?.otp_encrypted) return response.status(404).json({ error: 'Code expired or already used' });
  try { const code = decrypt(row.otp_encrypted).toString('utf8'); adminEvent('application', request.params.id, 'view_code'); response.setHeader('Cache-Control', 'no-store'); response.json({ code }); } catch { response.status(503).json({ error: 'Could not decrypt code' }); }
});
adminCreatorApi.patch('/applications/:id', (request, response) => {
  const body = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(500).default('') }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid decision' });
  const row = db.prepare('SELECT * FROM creator_applications WHERE id=?').get(request.params.id) as Application | undefined;
  if (!row || row.status !== 'under_review' || !row.selfie_encrypted || !row.otp_photo_encrypted || !row.selfie_result || !row.otp_result) return response.status(409).json({ error: 'Application is not ready for manual review' });
  for (const action of ['view_selfie', 'view_otp']) if (!db.prepare('SELECT 1 FROM creator_admin_events WHERE entity_type=? AND entity_id=? AND action=?').get('application', row.id, action)) return response.status(409).json({ error: 'Open both verification photos before deciding' });
  db.transaction(() => {
    db.prepare('UPDATE creator_applications SET status=?,reviewer_note=?,reviewed_at=?,updated_at=? WHERE id=?').run(body.data.decision, body.data.note, now(), now(), row.id);
    db.prepare('UPDATE users SET is_creator=?, updated_at=? WHERE id=?').run(body.data.decision === 'approved' ? 1 : 0, now(), row.user_id);
    adminEvent('application', row.id, body.data.decision, body.data.note);
  })();
  createNotification(row.user_id, 'creator_update', 'Creator application reviewed', `Your creator application has been ${body.data.decision}. Open Creator to see the details.`, null, row.id);
  publishDirectoryChanged();
  response.json({ application: safeApplication(application(row.user_id)) });
});
adminCreatorApi.patch('/config', (request, response) => {
  const body = z.object({ coinName: z.string().trim().min(2).max(30), rupeesPerCoin: z.number().int().min(1).max(100), minTopupRupees: z.number().int().min(1).max(100000), minWithdrawalCoins: z.number().int().min(1).max(100000), creatorSharePercent: z.number().int().min(1).max(99) }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid Coin settings' });
  db.prepare('UPDATE coin_config SET coin_name=?,rupees_per_coin=?,min_topup_rupees=?,min_withdrawal_coins=?,creator_share_percent=?,updated_at=? WHERE id=1').run(body.data.coinName, body.data.rupeesPerCoin, body.data.minTopupRupees, body.data.minWithdrawalCoins, body.data.creatorSharePercent, now());
  publishDirectoryChanged();
  adminEvent('coin_config', '1', 'update');
  response.json({ config: settings() });
});
adminCreatorApi.patch('/packages/:coins', (request, response) => {
  const body = z.object({ androidProductId: z.string().max(100), iosProductId: z.string().max(100), enabled: z.boolean() }).safeParse(request.body);
  if (!body.success) return response.status(400).json({ error: 'Invalid package' });
  const changed = db.prepare('UPDATE coin_packages SET android_product_id=?,ios_product_id=?,enabled=? WHERE coins=?').run(body.data.androidProductId, body.data.iosProductId, Number(body.data.enabled), Number(request.params.coins));
  if (!changed.changes) return response.status(404).json({ error: 'Package not found' });
  adminEvent('coin_package', request.params.coins, 'update');
  response.json({ updated: true });
});
adminCreatorApi.patch('/withdrawals/:id', (request, response) => {
  const body = z.object({ decision: z.enum(['approved', 'rejected', 'paid']), note: z.string().max(500).default(''), payoutReference: z.string().max(120).optional() }).safeParse(request.body);
  if (!body.success || body.data.decision === 'paid' && !body.data.payoutReference) return response.status(400).json({ error: 'Invalid withdrawal decision' });
  const current = db.prepare('SELECT * FROM creator_withdrawals WHERE id=?').get(request.params.id) as { user_id: string; coins: number; status: string } | undefined;
  if (!current || !(current.status === 'pending' && body.data.decision !== 'paid' || current.status === 'approved' && body.data.decision === 'paid')) return response.status(409).json({ error: 'Invalid withdrawal transition' });
  db.transaction(() => {
    db.prepare('UPDATE creator_withdrawals SET status=?,note=?,payout_reference=?,reviewed_at=COALESCE(reviewed_at,?),paid_at=? WHERE id=?').run(body.data.decision, body.data.note, body.data.payoutReference ?? null, now(), body.data.decision === 'paid' ? now() : null, request.params.id);
    if (body.data.decision === 'rejected') { db.prepare('UPDATE coin_wallets SET earned_coins=earned_coins+? WHERE user_id=?').run(current.coins, current.user_id); record(current.user_id, 'withdrawal_refund', 0, current.coins, null, request.params.id, 'Withdrawal refunded'); }
    adminEvent('withdrawal', request.params.id, body.data.decision, body.data.note);
  })();
  createNotification(current.user_id, 'withdrawal_update', 'Withdrawal update', `Your withdrawal has been ${body.data.decision}. Open your wallet for details.`, null, request.params.id);
  response.json({ updated: true });
});
export function serveCreatorAdmin(_request: Request, response: Response) { response.setHeader('Cache-Control', 'no-store'); response.sendFile(path.resolve(process.cwd(), 'public/admin-creators.html')); }
