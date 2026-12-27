import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import WebSocket from 'ws';

const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-reset-e2e-'));
const port = 7600 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['dist/index.js'], { env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
server.stderr.on('data', chunk => { output += chunk; });
const sockets = [];
let db;
async function call(route, method = 'GET', body, token) {
  const response = await fetch(base + '/api/v1' + route, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
function insert(table, row) {
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(row));
}
async function socketFor(token) {
  const socket = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
  sockets.push(socket);
  await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
  return socket;
}
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try { ready = (await fetch(base + '/health')).ok; if (ready) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Server did not start: ${output}`);
  const { data: owner } = await call('/sessions', 'POST', { termsAccepted: true, gender: 'Woman', name: 'Reset Test' });
  const { data: peer } = await call('/sessions', 'POST', { termsAccepted: true, gender: 'Man' });
  const u = owner.user.id, p = peer.user.id, created_at = new Date().toISOString();
  const confirmation = { confirmation: 'RESET_ANONYMOUS_PROFILE' };
  assert.equal((await call('/me', 'DELETE', confirmation)).status, 401);
  assert.equal((await call('/me', 'DELETE', {}, owner.token)).status, 400);
  assert.equal((await call('/me', 'DELETE', { ...confirmation, userId: p }, owner.token)).status, 400);
  db = new Database(path.join(dir, 'bloom.sqlite'));
  db.pragma('foreign_keys = ON');
  insert('friends', { user_id: u, friend_id: p, created_at });
  insert('friends', { user_id: p, friend_id: u, created_at });
  insert('friend_requests', { sender_id: u, receiver_id: p, created_at });
  insert('likes', { user_id: p, liked_id: u, kind: 'like', created_at });
  insert('blocks', { user_id: u, blocked_id: p, created_at });
  insert('conversations', { id: 'reset-chat', user_a: u, user_b: p, created_at });
  insert('messages', { id: 'reset-message', conversation_id: 'reset-chat', sender_id: u, type: 'image', text: 'private', created_at });
  insert('message_media', { message_id: 'reset-message', mime: 'image/png', bytes: Buffer.from('private image') });
  insert('one_view_payloads', { message_id: 'reset-message', text: 'private' });
  insert('conversation_reads', { conversation_id: 'reset-chat', user_id: p, last_read_at: created_at });
  insert('mails', { id: 'reset-mail', sender_id: u, recipient_id: p, mailbox_type: 'general', body: 'private', created_at });
  insert('notifications', { id: 'reset-notice', user_id: p, actor_id: u, kind: 'mail', title: 'Reset Test', body: 'private', created_at });
  insert('subscriptions', { id: 'reset-sub', user_id: u, provider: 'test', plan: 'premium', status: 'active', created_at });
  insert('reviews', { id: 'reset-review', user_id: u, rating: 5, comment: 'private', created_at });
  insert('coin_wallets', { user_id: u, purchased_coins: 20 });
  insert('coin_wallets', { user_id: p, purchased_coins: 30 });
  insert('coin_transactions', { id: 'reset-ledger', user_id: u, type: 'purchase', purchased_delta: 20, created_at });
  insert('coin_transactions', { id: 'peer-ledger', user_id: p, related_user_id: u, type: 'transfer_received', earned_delta: 10, note: 'Reset Test', created_at });
  insert('coin_vouchers', { code: 'RESET-VOUCHER', creator_user_id: u, coins: 5, amount_paise: 500, note: 'private', created_at });
  insert('creator_applications', { id: 'reset-application', user_id: u, status: 'selfie_required', consent_at: created_at, selfie_encrypted: Buffer.from('private'), created_at, updated_at: created_at });
  insert('creator_photo_fingerprints', { digest: 'reset-photo', application_id: 'reset-application', created_at });
  insert('creator_withdrawals', { id: 'reset-withdrawal', user_id: u, coins: 10, payout_paise: 800, commission_paise: 200, created_at });
  insert('creator_admin_events', { id: 'reset-audit', entity_type: 'application', entity_id: 'reset-application', action: 'view_selfie', note: 'private', created_at });
  insert('creator_admin_events', { id: 'reset-withdrawal-audit', entity_type: 'withdrawal', entity_id: 'reset-withdrawal', action: 'approved', created_at });
  // A failed deletion must roll back every preceding cleanup statement and retain the session.
  db.exec("CREATE TRIGGER reset_failure BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT, 'test failure'); END");
  assert.equal((await call('/me', 'DELETE', confirmation, owner.token)).status, 500);
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE id='reset-notice'").get());
  assert.equal((await call('/me', 'GET', null, owner.token)).status, 200);
  db.exec('DROP TRIGGER reset_failure');
  const first = await socketFor(owner.token), second = await socketFor(owner.token);
  const closed = [first, second].map(socket => once(socket, 'close', { signal: AbortSignal.timeout(5000) }));
  assert.equal((await call('/me', 'DELETE', confirmation, owner.token)).status, 204);
  for (const [code] of await Promise.all(closed)) assert.equal(code, 4001);
  assert.equal((await call('/me', 'GET', null, owner.token)).status, 401);
  assert.equal((await call('/me', 'DELETE', confirmation, owner.token)).status, 401);
  // Check every foreign-key reference to the deleted identity, not just the profile row.
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
    for (const fk of db.pragma(`foreign_key_list(${name})`)) if (fk.table === 'users') {
      assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE ${fk.from}=?`).get(u).n, 0, `${name}.${fk.from}`);
    }
  }
  for (const table of ['messages', 'message_media', 'one_view_payloads', 'conversation_reads', 'creator_applications', 'creator_photo_fingerprints', 'creator_withdrawals', 'creator_admin_events']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM coin_vouchers WHERE code='RESET-VOUCHER'").get().n, 0);
  assert.equal((await call('/me', 'GET', null, peer.token)).status, 200);
  assert.equal(db.prepare('SELECT purchased_coins FROM coin_wallets WHERE user_id=?').get(p).purchased_coins, 30);
  assert.equal(db.prepare("SELECT note FROM coin_transactions WHERE id='peer-ledger'").get().note, '');
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  const { data: fresh } = await call('/sessions', 'POST', { termsAccepted: true, gender: 'Woman' });
  assert.notEqual(fresh.user.id, u);
  assert.notEqual(fresh.user.bloomId, owner.user.bloomId);
  assert.equal(fresh.user.appMode, 'user');
  assert.equal(fresh.user.ageConfirmed, false);
  assert.equal(fresh.user.latitude, null);
  const mismatched = await call('/me/location', 'PATCH', { userId: u, latitude: 28.6, longitude: 77.2, city: 'Delhi', country: 'India' }, fresh.token);
  assert.equal(mismatched.status, 403, 'Old account location callback must not update fresh identity');
  const freshLocation = await call('/me/location', 'PATCH', { userId: fresh.user.id, latitude: 28.6, longitude: 77.2, city: 'Delhi', country: 'India', countryCode: 'IN' }, fresh.token);
  assert.equal(freshLocation.status, 200);
  assert.equal(freshLocation.data.user.latitude, 28.6);
  assert.ok(freshLocation.data.user.locationLabel.includes('Delhi'));
  console.log(JSON.stringify({ ok: true, confirmation: true, atomicDeletion: true, mediaDeletion: true, creatorDeletion: true, sessionRevoked: true, allSocketsClosed: true, peerAccountPreserved: true, freshOnboarding: true }));
} finally {
  for (const socket of sockets) socket.terminate();
  db?.close();
  const stopped = new Promise(resolve => server.once('exit', resolve)); server.kill('SIGTERM'); await stopped;
  await rm(dir, { recursive: true, force: true });
}
