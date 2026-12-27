import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import WebSocket from 'ws';

const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-push-e2e-'));
const port = 8200 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
const sent = [];
const ticketTokens = new Map();
let failNext = false;
let output = '';
const mock = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const payload = JSON.parse(Buffer.concat(chunks).toString());
  res.setHeader('content-type', 'application/json');
  if (req.url === '/send') {
    if (failNext) { failNext = false; res.writeHead(503); res.end('{}'); return; }
    const tickets = payload.map(message => {
      sent.push(message);
      if (message.to === 'ExpoPushToken[dead]') return { status: 'error', details: { error: 'DeviceNotRegistered' } };
      const id = `ticket-${sent.length}`;
      ticketTokens.set(id, message.to);
      return { status: 'ok', id };
    });
    res.end(JSON.stringify({ data: tickets }));
  } else res.end(JSON.stringify({ data: Object.fromEntries(payload.ids.map(id => [id,
    ticketTokens.get(id) === 'ExpoPushToken[receiptdead]' ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' },
  ])) }));
});
await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
let server;
let db;
const sockets = [];
async function waitFor(predicate, label) {
  for (let i = 0; i < 120; i++) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${label}\n${output}`);
}
async function start(enabled = true) {
  server = spawn(process.execPath, ['dist/index.js'], {
    env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port), PUSH_ENABLED: String(enabled),
      PUSH_TEST_API_URL: `http://127.0.0.1:${mock.address().port}`, EXPO_ACCESS_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', chunk => { output += chunk; });
  server.stderr.on('data', chunk => { output += chunk; });
  await waitFor(async () => { try { return (await fetch(base + '/health')).ok; } catch { return false; } }, 'API startup');
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  const exited = once(server, 'exit'); server.kill('SIGTERM'); await exited;
}
async function call(route, method = 'GET', body, token) {
  const response = await fetch(base + '/api/v1' + route, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
async function register(session, token) {
  assert.equal((await call('/me/push-devices', 'POST', { token, userId: session.user.id, platform: 'android' }, session.token)).status, 204);
}
const hasKind = (kind, userId) => sent.some(item => item.data.kind === kind && item.data.userId === userId);
try {
  // Queue while worker is disabled, then prove restart delivers without recipient sockets.
  await start(false);
  db = new Database(path.join(dir, 'bloom.sqlite')); db.pragma('foreign_keys = ON');
  const a = (await call('/sessions', 'POST', { termsAccepted: true, gender: 'Man', name: 'Sender Test' })).data;
  const b = (await call('/sessions', 'POST', { termsAccepted: true, gender: 'Woman', name: 'Recipient Test' })).data;
  db.prepare('INSERT INTO coin_wallets(user_id,purchased_coins) VALUES (?,100)').run(a.user.id);
  assert.equal((await call('/me/push-devices', 'POST', { token: 'bad', platform: 'android', userId: b.user.id }, b.token)).status, 400);
  assert.equal((await call('/me/push-devices', 'POST', { token: 'ExpoPushToken[x]', platform: 'android', userId: a.user.id }, b.token)).status, 403);
  assert.equal((await call('/me/push-devices', 'POST', {})).status, 401);
  await register(a, 'ExpoPushToken[a]');
  for (const token of ['b1', 'b2', 'dead', 'receiptdead']) await register(b, `ExpoPushToken[${token}]`);
  await call(`/friends/${b.user.id}`, 'POST', {}, a.token);
  await call(`/friends/${b.user.id}`, 'POST', {}, a.token);
  assert.equal(db.prepare("SELECT count(*) AS n FROM notifications WHERE kind='friend_request'").get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM push_deliveries').get().n, 4);
  assert.equal(sent.length, 0);
  await stop(); await start();
  await waitFor(() => hasKind('friend_request', b.user.id), 'closed app friend request');
  assert.equal(sent.filter(item => item.data.kind === 'friend_request').length, 4);
  await waitFor(() => db.prepare("SELECT count(*) AS n FROM push_devices WHERE token='ExpoPushToken[dead]'").get().n === 0, 'invalid ticket token cleanup');
  db.prepare('UPDATE push_deliveries SET next_attempt_at=0 WHERE receipt_id IS NOT NULL').run();
  await waitFor(() => db.prepare("SELECT count(*) AS n FROM push_devices WHERE token='ExpoPushToken[receiptdead]'").get().n === 0, 'invalid receipt token cleanup');
  assert.ok(sent.every(item => item.sound === 'default' && item.channelId === 'default' && item.priority === 'high'));

  await call(`/friend-requests/${a.user.id}/accept`, 'POST', {}, b.token);
  const conversationResult = await call('/conversations', 'POST', { partnerId: b.user.id }, a.token);
  assert.equal(conversationResult.status, 201);
  const conversationId = conversationResult.data.conversationId;
  const privateText = 'Never include this private one view text in a push';
  await call(`/conversations/${conversationId}/messages`, 'POST', { type: 'text', text: privateText, oneView: true }, a.token);
  await call('/mail', 'POST', { recipientId: b.user.id, mailboxType: 'general', subject: 'Hello', body: 'Mail body' }, a.token);
  await call(`/likes/${b.user.id}`, 'POST', { kind: 'like' }, a.token);
  await call('/points/transfer', 'POST', { recipientId: b.user.id, amount: 1 }, a.token);
  for (const [kind, user] of [['friend_accepted', a], ['chat_message', b], ['general_mail', b], ['dating_like', b], ['points_received', b]]) {
    await waitFor(() => hasKind(kind, user.user.id), kind);
  }
  assert.equal(JSON.stringify(sent).includes(privateText), false, 'One-view content must remain private');
  assert.equal(sent.find(item => item.data.kind === 'chat_message').data.conversationId, conversationId);

  // Only the caller connects. Recipient stays offline throughout the incoming-call test.
  const socket = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${a.token}`); sockets.push(socket);
  await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
  const invite = callId => socket.send(JSON.stringify({ type: 'call.invite', conversationId, targetUserId: b.user.id, payload: { callId, mode: 'Voice' } }));
  invite('call-test');
  await waitFor(() => hasKind('incoming_call', b.user.id), 'offline incoming call');
  assert.equal((await call(`/conversations/${conversationId}/call-invitation`, 'GET', undefined, b.token)).data.invitation.callId, 'call-test');
  socket.send(JSON.stringify({ type: 'call.end', conversationId, targetUserId: b.user.id, payload: { callId: 'call-test' } }));
  await waitFor(() => !db.prepare('SELECT 1 FROM call_invitations WHERE call_id=?').get('call-test'), 'call cancellation');
  assert.equal((await call(`/conversations/${conversationId}/call-invitation`, 'GET', undefined, b.token)).data.invitation, null);

  // Retry survives a provider failure; a blocked sender cannot deliver queued alerts.
  failNext = true;
  await call('/mail', 'POST', { recipientId: b.user.id, mailboxType: 'general', subject: 'Retry', body: 'Retry delivery', expectedCost: 10 }, a.token);
  await waitFor(() => db.prepare('SELECT 1 FROM push_deliveries WHERE attempts>0 AND receipt_id IS NULL').get(), 'retry after provider outage');
  db.prepare('UPDATE push_deliveries SET next_attempt_at=0 WHERE receipt_id IS NULL').run();
  await waitFor(() => sent.some(item => item.body.startsWith('Retry:')), 'retried delivery');
  await stop(); await start(false);
  const beforeBlock = sent.length;
  await call('/mail', 'POST', { recipientId: b.user.id, mailboxType: 'general', subject: 'Blocked', body: 'Must not arrive', expectedCost: 10 }, a.token);
  await call(`/blocks/${a.user.id}`, 'POST', {}, b.token);
  await stop(); await start();
  await waitFor(() => !db.prepare('SELECT 1 FROM push_deliveries WHERE receipt_id IS NULL').get(), 'blocked queue removal');
  assert.equal(sent.length, beforeBlock);
  assert.equal((await call(`/likes/${b.user.id}`, 'POST', { kind: 'like' }, a.token)).status, 403);

  // Token ownership changes discard old deliveries; unregister and profile reset cascade.
  await register(a, 'ExpoPushToken[b1]');
  assert.equal(db.prepare("SELECT user_id FROM push_devices WHERE token='ExpoPushToken[b1]'").get().user_id, a.user.id);
  assert.equal((await call('/me/push-devices', 'DELETE', { token: 'ExpoPushToken[b1]' }, b.token)).status, 204);
  assert.ok(db.prepare("SELECT 1 FROM push_devices WHERE token='ExpoPushToken[b1]'").get(), 'Other accounts cannot unregister a device');
  await call('/me/push-devices', 'DELETE', { token: 'ExpoPushToken[b1]' }, a.token);
  assert.equal(db.prepare("SELECT 1 FROM push_devices WHERE token='ExpoPushToken[b1]'").get(), undefined);
  await call('/me', 'DELETE', { confirmation: 'RESET_ANONYMOUS_PROFILE' }, b.token);
  assert.equal(db.prepare('SELECT count(*) AS n FROM push_devices WHERE user_id=?').get(b.user.id).n, 0);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  console.log('Push E2E passed: offline delivery, restart durability, multi-device, deduplication, receipts, retries, calls, privacy, blocking, token ownership and reset.');
} finally {
  for (const socket of sockets) socket.terminate();
  await stop(); db?.close(); await new Promise(resolve => mock.close(resolve));
  const resolved = path.resolve(dir);
  if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('bloom-push-e2e-')) throw new Error('Unexpected test directory');
  await rm(resolved, { recursive: true, force: true });
}
