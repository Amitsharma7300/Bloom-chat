import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-mail-e2e-'));
const port = 9000 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let server;
let db;
let output = '';
async function start() {
  server = spawn(process.execPath, ['dist/index.js'], { env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port), PUSH_ENABLED: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', chunk => { output += chunk; });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/health')).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Server not ready: ' + output);
}
async function stop() { if (server && server.exitCode === null) { const done = once(server, 'exit'); server.kill('SIGTERM'); await done; } }
async function call(route, method = 'GET', body, token) {
  const response = await fetch(base + '/api/v1' + route, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
let serial = 0;
const send = (a, b, extra = {}) => call('/mail', 'POST', { recipientId: b.user.id, body: 'Hello', clientRequestId: `mail-test-${++serial}`, ...extra }, a.token);
const quote = (a, b) => call(`/mail/quote/${b.user.id}`, 'GET', null, a.token);
try {
  await start();
  db = new Database(path.join(dir, 'bloom.sqlite')); db.pragma('foreign_keys = ON');
  const a = (await call('/sessions', 'POST', { termsAccepted: true, gender: 'Man' })).data;
  const b = (await call('/sessions', 'POST', { termsAccepted: true, gender: 'Woman' })).data;
  const c = (await call('/sessions', 'POST', { termsAccepted: true, gender: 'Woman' })).data;
  assert.equal((await quote(a, b)).data.cost, 0);
  const first = await send(a, b, { body: 'word '.repeat(200), clientRequestId: 'first-mail-001' });
  assert.equal(first.status, 201); assert.equal(first.data.chargedCoins, 0);
  const direct = await call(`/mail/${first.data.mailId}`, 'GET', null, b.token);
  assert.equal(direct.status, 200);
  assert.equal(direct.data.mail.body, 'word '.repeat(200).trim());
  assert.equal(direct.data.mail.subject, '');
  assert.equal((await call(`/mail/${first.data.mailId}`, 'GET', null, c.token)).status, 404, 'Unrelated user cannot open mail notification target');
  assert.equal((await quote(a, b)).data.cost, 10);
  assert.equal((await send(a, b)).status, 409, 'Unconfirmed price must not charge');
  assert.equal((await send(a, b, { expectedCost: 10 })).status, 402, 'Insufficient coins must not send');
  assert.equal((await send(a, b, { body: 'word '.repeat(201), expectedCost: 10 })).status, 400);
  assert.equal((await send(a, c, { body: 'word '.repeat(200), subject: 'Extra' })).status, 400, 'Subject counts toward limit');
  assert.equal((await quote(a, c)).data.cost, 0, 'Failed validation must not use free mail');
  await call(`/mail/${first.data.mailId}`, 'DELETE', null, b.token);
  assert.equal((await call(`/mail/${first.data.mailId}`, 'GET', null, b.token)).status, 404);
  assert.equal((await quote(a, b)).data.cost, 10, 'Deletion must not reset free allowance');
  const replayFree = await send(a, b, { body: 'word '.repeat(200), clientRequestId: 'first-mail-001' });
  assert.equal(replayFree.data.duplicate, true);
  db.prepare('INSERT INTO coin_wallets(user_id,purchased_coins,earned_coins) VALUES (?,?,?)').run(a.user.id, 16, 4);
  db.exec("CREATE TRIGGER fail_test_mail BEFORE INSERT ON mails BEGIN SELECT RAISE(ABORT,'test storage failure'); END");
  assert.equal((await send(a, b, { expectedCost: 10 })).status, 500);
  assert.equal((await quote(a, b)).data.balance, 20, 'Storage failure must roll back the coin deduction');
  assert.equal(db.prepare("SELECT count(*) AS n FROM coin_transactions WHERE type='mail_send'").get().n, 0);
  db.exec('DROP TRIGGER fail_test_mail');
  const paid = await send(a, b, { expectedCost: 10, clientRequestId: 'paid-mail-001' });
  assert.equal(paid.status, 201); assert.equal(paid.data.chargedCoins, 10);
  assert.deepEqual(db.prepare('SELECT purchased_coins,earned_coins FROM coin_wallets WHERE user_id=?').get(a.user.id), { purchased_coins: 10, earned_coins: 0 });
  assert.equal((await send(a, b, { expectedCost: 10, clientRequestId: 'paid-mail-001' })).data.duplicate, true);
  assert.equal((await send(a, b, { body: 'Different', expectedCost: 10, clientRequestId: 'paid-mail-001' })).status, 409);
  assert.equal((await quote(a, b)).data.balance, 10);
  assert.equal(db.prepare("SELECT count(*) AS n FROM coin_transactions WHERE type='mail_send'").get().n, 1);
  assert.equal((await send(b, a)).data.chargedCoins, 0, 'Each direction gets its own free first mail');
  assert.equal((await send(a, c)).data.chargedCoins, 0, 'Different recipient gets its own free first mail');
  db.prepare('UPDATE users SET is_creator=1,app_mode=? WHERE id=?').run('creator', b.user.id);
  await call('/me/mode', 'PATCH', { mode: 'creator' }, a.token);
  assert.equal((await send(a, b, { expectedCost: 10, mailboxType: 'creator' })).data.chargedCoins, 10, 'Creator mailbox shares free allowance');
  assert.equal((await quote(a, b)).data.balance, 0);
  assert.equal((await send(a, b, { expectedCost: 10 })).status, 402);
  db.prepare('UPDATE coin_wallets SET purchased_coins=10 WHERE user_id=?').run(a.user.id);
  const parallel = await Promise.all([send(a, b, { expectedCost: 10 }), send(a, b, { expectedCost: 10 })]);
  assert.deepEqual(parallel.map(result => result.status).sort(), [201, 402], 'Concurrent sends must not overspend');
  db.prepare('UPDATE coin_wallets SET purchased_coins=10 WHERE user_id=?').run(a.user.id);
  const retried = await Promise.all([send(a, b, { expectedCost: 10, clientRequestId: 'same-paid-request' }), send(a, b, { expectedCost: 10, clientRequestId: 'same-paid-request' })]);
  assert.equal(retried.filter(result => result.data.duplicate === true).length, 1);
  assert.equal((await quote(a, b)).data.balance, 0);
  await stop(); await start();
  assert.equal((await quote(a, b)).data.cost, 10, 'Usage must survive restart');
  await stop();
  db.exec("DROP TABLE mail_send_history; DELETE FROM schema_migrations WHERE name='mail_pricing_v1'");
  await start();
  assert.equal((await quote(a, b)).data.cost, 10, 'Existing stored mail must seed usage on upgrade');
  assert.ok(db.prepare("SELECT 1 FROM coin_transactions WHERE type='mail_send'").get(), 'Upgrade must preserve wallet history');
  await call(`/blocks/${a.user.id}`, 'POST', {}, b.token);
  assert.equal((await send(a, b, { expectedCost: 10 })).status, 403);
  assert.equal((await quote(a, b)).status, 403);
  await call('/me', 'DELETE', { confirmation: 'RESET_ANONYMOUS_PROFILE' }, a.token);
  assert.equal(db.prepare('SELECT count(*) AS n FROM mail_send_history WHERE sender_id=? OR recipient_id=?').get(a.user.id, a.user.id).n, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  console.log('Mail E2E passed: first free per recipient, 200-word limit, 10-Coin charging, price consent, deletion, replies, creator mail, retries, concurrency, restart and reset.');
} finally {
  await stop(); db?.close();
  if (path.dirname(path.resolve(dir)) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('bloom-mail-e2e-')) throw new Error('Unexpected test directory');
  await rm(dir, { recursive: true, force: true });
}
