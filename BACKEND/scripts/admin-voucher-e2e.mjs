import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-admin-voucher-'));
const port = 9400 + Math.floor(Math.random() * 300);
const base = 'http://127.0.0.1:' + port;
const adminKey = 'local-voucher-regression-admin-key-not-production';
let server, db, errors = '';
async function call(route, method = 'GET', body, headers = {}) {
  const result = await fetch(base + route, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: result.status, data: result.status === 204 ? null : await result.json() };
}
const grant = (body, key = adminKey) => call('/admin/api/creators/vouchers/grant', 'POST', body, { 'x-admin-key': key });
try {
  server = spawn(process.execPath, ['dist/index.js'], {
    env: { ...process.env, DATABASE_URL: '', NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port), ADMIN_API_KEY: adminKey, PUSH_ENABLED: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', chunk => { errors += chunk; });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/health')).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Test server did not start: ' + errors);
  db = new Database(path.join(dir, 'bloom.sqlite'));
  const register = async gender => {
    const result = await call('/api/v1/sessions', 'POST', { termsAccepted: true, gender });
    assert.equal(result.status, 201);
    return result.data;
  };
  const a = await register('Man'), b = await register('Woman'), removed = await register('Other');
  const body = { recipientBloomId: a.user.bloomId, amountRupees: 500, requestId: 'voucher-regression-500', note: 'Authorized administrative voucher' };
  assert.equal((await grant(body, '')).status, 401);
  assert.equal((await grant({ ...body, amountRupees: 0 })).status, 400);
  assert.equal((await grant({ ...body, amountRupees: 500.5 })).status, 400);
  await call('/api/v1/me', 'DELETE', { confirmation: 'RESET_ANONYMOUS_PROFILE' }, { authorization: 'Bearer ' + removed.token });
  assert.equal((await grant({ ...body, recipientBloomId: removed.user.bloomId })).status, 404);

  const result = await grant(body);
  assert.equal(result.status, 201);
  assert.equal(result.data.recipientBloomId, a.user.bloomId);
  assert.equal(result.data.voucher.amountRupees, 500);
  assert.equal(result.data.voucher.coins, 500);
  assert.equal(result.data.voucher.status, 'redeemed');
  assert.equal(result.data.wallet.purchasedCoins, 500);
  assert.equal(result.data.wallet.earnedCoins, 0);
  const replay = await grant(body);
  assert.equal(replay.status, 200); assert.equal(replay.data.duplicate, true);
  assert.equal(replay.data.wallet.totalCoins, 500);
  const bareIdReplay = await grant({ ...body, recipientBloomId: a.user.bloomId.replace(/^BLOOM-/, '') });
  assert.equal(bareIdReplay.status, 200); assert.equal(bareIdReplay.data.wallet.totalCoins, 500);
  assert.equal((await grant({ ...body, amountRupees: 1000 })).status, 409);
  assert.equal((await grant({ ...body, recipientBloomId: b.user.bloomId })).status, 409);

  const history = db.prepare('SELECT * FROM coin_transactions WHERE user_id=?').all(a.user.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].type, 'voucher_redeemed');
  assert.equal(history[0].purchased_delta, 500);
  assert.equal(history[0].monetary_paise, 50000);
  assert.equal(db.prepare("SELECT count(*) AS n FROM creator_admin_events WHERE action='grant'").get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM coin_wallets WHERE user_id=?').get(b.user.id).n, 0);
  const redeemAgain = await call('/api/v1/coins/vouchers/redeem', 'POST', { code: result.data.voucher.code }, { authorization: 'Bearer ' + b.token });
  assert.equal(redeemAgain.status, 409, 'A credited voucher cannot be claimed by another member');

  db.prepare('UPDATE coin_config SET rupees_per_coin=2 WHERE id=1').run();
  assert.equal((await grant(body)).data.voucher.coins, 500, 'Replay retains the original amount when rates change');
  const converted = await grant({ ...body, requestId: 'voucher-rate-conversion' });
  assert.equal(converted.data.voucher.coins, 250);
  assert.equal(converted.data.wallet.totalCoins, 750);
  assert.equal((await grant({ ...body, amountRupees: 501, requestId: 'voucher-invalid-rate' })).status, 409);
  db.prepare('UPDATE coin_config SET rupees_per_coin=1 WHERE id=1').run();

  db.exec("CREATE TRIGGER fail_voucher_record BEFORE INSERT ON coin_transactions BEGIN SELECT RAISE(ABORT,'test voucher storage failure'); END");
  const rowsBefore = db.prepare('SELECT count(*) AS n FROM coin_vouchers').get().n;
  assert.equal((await grant({ ...body, requestId: 'voucher-failed-storage' })).status, 409);
  assert.equal(db.prepare('SELECT purchased_coins AS n FROM coin_wallets WHERE user_id=?').get(a.user.id).n, 750);
  assert.equal(db.prepare('SELECT count(*) AS n FROM coin_vouchers').get().n, rowsBefore);
  db.exec('DROP TRIGGER fail_voucher_record');

  const concurrent = await Promise.all([grant({ ...body, requestId: 'voucher-concurrent' }), grant({ ...body, requestId: 'voucher-concurrent' })]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 201]);
  assert.equal(db.prepare('SELECT purchased_coins AS n FROM coin_wallets WHERE user_id=?').get(a.user.id).n, 1250);
  assert.equal(db.prepare("SELECT count(*) AS n FROM creator_admin_events WHERE action='grant'").get().n, 3);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  console.log('Admin voucher E2E: admin authorization, recipient, rupee conversion, wallet/history/audit, replay, conflict, rollback and concurrent duplicate protection passed.');
} finally {
  if (server && server.exitCode === null) { const done = once(server, 'exit'); server.kill('SIGTERM'); await done; }
  db?.close();
  if (path.dirname(path.resolve(dir)) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('bloom-admin-voucher-')) throw new Error('Unexpected test directory');
  await rm(dir, { recursive: true, force: true });
}
