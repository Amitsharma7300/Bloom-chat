import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { subscriptionExpiry } from '../dist/subscriptionTerm.js';

assert.equal(subscriptionExpiry('2026-12-28T17:00:00.000Z', 'monthly'), '2027-01-28T17:00:00.000Z');
assert.equal(subscriptionExpiry('2027-01-31T17:00:00.000Z', 'monthly'), '2027-02-28T17:00:00.000Z');
assert.equal(subscriptionExpiry('2028-01-31T17:00:00.000Z', 'monthly'), '2028-02-29T17:00:00.000Z');
assert.equal(subscriptionExpiry('2027-01-30T20:00:00.000Z', 'monthly'), '2027-02-27T20:00:00.000Z', 'India calendar month must use the local day');
assert.equal(subscriptionExpiry('2026-12-28T17:00:00.000Z', 'weekly'), '2027-01-04T17:00:00.000Z');

const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-admin-subscription-'));
const port = 9700 + Math.floor(Math.random() * 300);
const base = 'http://127.0.0.1:' + port;
const key = 'local-subscription-regression-admin-not-production';
let server, db, errors = '';
async function call(route, method = 'GET', body, headers = {}) {
  const response = await fetch(base + route, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
const grant = (body, admin = key) => call('/admin/api/ads/subscriptions/grant', 'POST', body, { 'x-admin-key': admin });
try {
  server = spawn(process.execPath, ['dist/index.js'], { env: { ...process.env, DATABASE_URL: '', NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port), ADMIN_API_KEY: key, PUSH_ENABLED: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', chunk => { errors += chunk; });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/health')).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, errors);
  db = new Database(path.join(dir, 'bloom.sqlite'));
  const a = (await call('/api/v1/sessions', 'POST', { termsAccepted: true, gender: 'Man' })).data;
  const b = (await call('/api/v1/sessions', 'POST', { termsAccepted: true, gender: 'Woman' })).data;
  const removed = (await call('/api/v1/sessions', 'POST', { termsAccepted: true, gender: 'Other' })).data;
  db.prepare('INSERT INTO coin_wallets(user_id,purchased_coins,earned_coins) VALUES (?,500,0)').run(a.user.id);
  const body = { recipientBloomId: a.user.bloomId, plan: 'monthly', requestId: 'monthly-admin-regression' };
  assert.equal((await grant(body, '')).status, 401);
  assert.equal((await grant({ ...body, plan: 'invalid' })).status, 400);
  await call('/api/v1/me', 'DELETE', { confirmation: 'RESET_ANONYMOUS_PROFILE' }, { authorization: 'Bearer ' + removed.token });
  assert.equal((await grant({ ...body, recipientBloomId: removed.user.bloomId })).status, 404);
  const start = Date.now();
  const result = await grant(body);
  assert.equal(result.status, 201);
  assert.equal(result.data.premium, true);
  assert.equal(result.data.subscription.plan, 'monthly');
  assert.equal(result.data.subscription.provider, 'admin_grant');
  assert.ok(Date.parse(result.data.premiumUntil) > start + 27 * 86400000);
  const me = await call('/api/v1/me', 'GET', null, { authorization: 'Bearer ' + a.token });
  assert.equal(me.data.user.premium, true);
  assert.equal(me.data.user.premiumUntil, result.data.premiumUntil);
  const status = await call('/admin/api/ads/subscriptions/' + a.user.bloomId.replace('BLOOM-', ''), 'GET', null, { 'x-admin-key': key });
  assert.equal(status.data.premium, true);
  assert.equal(status.data.subscription.plan, 'monthly');
  const replay = await grant({ ...body, recipientBloomId: a.user.bloomId.replace('BLOOM-', '') });
  assert.equal(replay.status, 200); assert.equal(replay.data.duplicate, true);
  assert.equal(replay.data.premiumUntil, result.data.premiumUntil);
  assert.equal((await grant({ ...body, recipientBloomId: b.user.bloomId })).status, 409);
  assert.equal((await grant({ ...body, plan: 'weekly' })).status, 409);
  assert.equal(db.prepare('SELECT count(*) AS n FROM subscriptions WHERE user_id=?').get(a.user.id).n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM creator_admin_events WHERE entity_type='subscription'").get().n, 1);
  assert.equal(db.prepare('SELECT purchased_coins FROM coin_wallets WHERE user_id=?').get(a.user.id).purchased_coins, 500);
  assert.equal(db.prepare('SELECT count(*) AS n FROM coin_transactions WHERE user_id=?').get(a.user.id).n, 0);

  db.exec("CREATE TRIGGER fail_subscription_audit BEFORE INSERT ON creator_admin_events WHEN NEW.entity_type='subscription' BEGIN SELECT RAISE(ABORT,'test audit failure'); END");
  assert.equal((await grant({ ...body, requestId: 'subscription-failed-audit' })).status, 409);
  assert.equal(db.prepare('SELECT premium_until FROM users WHERE id=?').get(a.user.id).premium_until, result.data.premiumUntil);
  assert.equal(db.prepare('SELECT count(*) AS n FROM subscriptions WHERE user_id=?').get(a.user.id).n, 1);
  db.exec('DROP TRIGGER fail_subscription_audit');
  const concurrent = await Promise.all([grant({ ...body, requestId: 'subscription-retry-pair' }), grant({ ...body, requestId: 'subscription-retry-pair' })]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 201]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM subscriptions WHERE user_id=?').get(a.user.id).n, 2);
  assert.equal(concurrent[0].data.premiumUntil, subscriptionExpiry(result.data.premiumUntil, 'monthly'));
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  console.log('Admin subscription E2E: authorization, monthly activation, India month boundaries, live profile status, idempotence, existing term preservation, wallet unchanged, rollback and duplicate protection passed.');
} finally {
  if (server && server.exitCode === null) { const done = once(server, 'exit'); server.kill('SIGTERM'); await done; }
  db?.close();
  if (path.dirname(path.resolve(dir)) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('bloom-admin-subscription-')) throw new Error('Unexpected test directory');
  await rm(dir, { recursive: true, force: true });
}
