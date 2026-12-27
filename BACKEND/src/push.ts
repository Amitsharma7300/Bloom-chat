import { db, id } from './database.js';

export function enqueuePush(notificationId: string, userId: string, data: Record<string, unknown>, ttlSeconds = 86400) {
  const devices = db.prepare('SELECT token FROM push_devices WHERE user_id=?').all(userId) as { token: string }[];
  const time = Date.now();
  const insert = db.prepare('INSERT OR IGNORE INTO push_deliveries (id,notification_id,token,data,expires_at,next_attempt_at) VALUES (?,?,?,?,?,?)');
  for (const device of devices) insert.run(id('push'), notificationId, device.token, JSON.stringify({ ...data, userId, notificationId }), time + ttlSeconds * 1000, time);
}

type Delivery = { id: string; token: string; title: string; body: string; data: string; expires_at: number; attempts: number; receipt_id: string | null };
type Result = { status: 'ok' | 'error'; id?: string; details?: { error?: string } };
let running = false;

async function provider(path: string, payload: unknown) {
  let base = 'https://exp.host/--/api/v2/push';
  // Local fake provider is available only to isolated integration tests.
  if (process.env.NODE_ENV === 'test' && process.env.PUSH_TEST_API_URL) {
    const url = new URL(process.env.PUSH_TEST_API_URL);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('Invalid test push provider');
    base = url.href.replace(/\/$/, '');
  }
  const response = await fetch(`${base}/${path}`, {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Push provider HTTP ${response.status}`);
  return await response.json() as { data?: Result[] | Record<string, Result>; errors?: { code?: string }[] };
}

function retry(row: Delivery) {
  if (row.attempts >= 7) {
    console.warn('Push delivery abandoned after retries', row.id);
    db.prepare('DELETE FROM push_deliveries WHERE id=?').run(row.id);
  } else db.prepare('UPDATE push_deliveries SET attempts=attempts+1,next_attempt_at=? WHERE id=?')
    .run(Date.now() + Math.min(900_000, 5000 * 2 ** row.attempts), row.id);
}

function fail(row: Delivery, result: Result) {
  const code = result.details?.error ?? 'UnknownProviderError';
  if (code === 'DeviceNotRegistered') db.prepare('DELETE FROM push_devices WHERE token=?').run(row.token);
  else if (['MessageTooBig', 'MismatchSenderId', 'InvalidCredentials'].includes(code)) {
    console.warn('Push configuration or payload error', row.id, code);
    db.prepare('DELETE FROM push_deliveries WHERE id=?').run(row.id);
  } else {
    // A failed receipt means delivery failed: retry sending, not the same receipt.
    if (row.receipt_id) db.prepare('UPDATE push_deliveries SET receipt_id=NULL WHERE id=?').run(row.id);
    retry(row);
  }
}

export async function processPushQueue() {
  if (running || process.env.PUSH_ENABLED !== 'true') return;
  running = true;
  try {
    db.prepare('DELETE FROM push_deliveries WHERE expires_at<=?').run(Date.now());
    db.prepare('DELETE FROM call_invitations WHERE expires_at<=?').run(Date.now());
    // Recheck privacy and relationships at delivery time, including after offline retries.
    db.prepare(`DELETE FROM push_deliveries WHERE EXISTS (
      SELECT n.id FROM notifications n JOIN users u ON u.id=n.user_id
      WHERE n.id=push_deliveries.notification_id AND ((n.kind='creator_mail' AND u.app_mode<>'creator') OR EXISTS (
        SELECT 1 FROM blocks b WHERE (b.user_id=n.user_id AND b.blocked_id=n.actor_id)
          OR (b.user_id=n.actor_id AND b.blocked_id=n.user_id))))`).run();
    db.prepare(`DELETE FROM push_deliveries WHERE EXISTS (
      SELECT n.id FROM notifications n WHERE n.id=push_deliveries.notification_id AND n.kind='incoming_call' AND NOT EXISTS (
        SELECT 1 FROM call_invitations c WHERE c.call_id=json_extract(push_deliveries.data,'$.callId') AND c.expires_at>?))`).run(Date.now());
    const rows = db.prepare(`SELECT d.*,n.title,n.body FROM push_deliveries d JOIN notifications n ON n.id=d.notification_id
      WHERE d.next_attempt_at<=? ORDER BY d.next_attempt_at LIMIT 100`).all(Date.now()) as Delivery[];
    const sending = rows.filter(row => !row.receipt_id);
    const receipts = rows.filter(row => row.receipt_id);
    if (sending.length) {
      try {
        const result = await provider('send', sending.map(row => ({ to: row.token, title: row.title.slice(0, 120), body: row.body.slice(0, 240),
          data: JSON.parse(row.data), sound: 'default', priority: 'high', channelId: 'default',
          ttl: Math.max(1, Math.floor((row.expires_at - Date.now()) / 1000)),
        })));
        if (!Array.isArray(result.data) || result.data.length !== sending.length) throw new Error('Invalid push ticket response');
        for (const [index, row] of sending.entries()) {
          const ticket = result.data[index];
          if (ticket.status === 'ok' && ticket.id) db.prepare('UPDATE push_deliveries SET receipt_id=?,attempts=0,next_attempt_at=? WHERE id=?')
            .run(ticket.id, Date.now() + 15 * 60_000, row.id);
          else fail(row, ticket);
        }
      } catch (error) {
        console.warn('Push send failed; queued for retry', error instanceof Error ? error.message : 'Unknown error');
        for (const row of sending) retry(row);
      }
    }
    if (receipts.length) {
      try {
        const result = await provider('getReceipts', { ids: receipts.map(row => row.receipt_id) });
        if (!result.data || Array.isArray(result.data)) throw new Error('Invalid push receipt response');
        for (const row of receipts) {
          const receipt = result.data[row.receipt_id!];
          if (!receipt) retry(row);
          else if (receipt.status === 'ok') db.prepare('DELETE FROM push_deliveries WHERE id=?').run(row.id);
          else fail(row, receipt);
        }
      } catch {
        console.warn('Push receipt lookup failed; queued for retry');
        for (const row of receipts) retry(row);
      }
    }
  } finally { running = false; }
}

export function startPushWorker() {
  const tick = () => { void processPushQueue().catch(error => console.error('Push worker failed', error instanceof Error ? error.message : 'Unknown error')); };
  tick();
  const timer = setInterval(tick, 2000);
  timer.unref();
  return () => clearInterval(timer);
}
