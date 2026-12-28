// Exercise the real PostgreSQL adapter and complete startup migrations without
// connecting to a live database. Only the pg-native transport is substituted.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const originalLoad = Module._load;
const store = new Database(':memory:');
const statements = [];
const dir = mkdtempSync(path.join(os.tmpdir(), 'bloom-postgres-startup-'));
const previousEnvironment = Object.fromEntries(['DATABASE_URL', 'DATA_DIR', 'NODE_ENV', 'SEED_DEMO'].map(key => [key, process.env[key]]));

class TestNativeClient {
  connectSync() {}
  end() {}
  querySync(sql, values = []) {
    statements.push(sql);
    if (/^SET TIME ZONE/i.test(sql)) return [];
    // SQLite already supports 64-bit integers and has no ALTER COLUMN TYPE.
    // Record PostgreSQL's widening statements for migration assertions below.
    if (/^ALTER TABLE \w+ ALTER COLUMN \w+ TYPE BIGINT$/i.test(sql)) return [];
    if (/FROM information_schema.columns/i.test(sql)) {
      return store.pragma('table_info("' + String(values[0]).replaceAll('"', '""') + '")').map(column => ({ name: column.name }));
    }
    const statement = store.prepare(sql);
    const bindings = Object.fromEntries(values.map((value, index) => [String(index + 1), value]));
    if (statement.reader) return values.length ? statement.all(bindings) : statement.all();
    if (values.length) statement.run(bindings);
    else statement.run();
    return [];
  }
}

try {
  Module._load = function(specifier, ...args) {
    return specifier === 'pg-native' ? TestNativeClient : originalLoad.call(this, specifier, ...args);
  };
  process.env.DATABASE_URL = 'postgresql://test-transport-only';
  process.env.DATA_DIR = dir;
  process.env.NODE_ENV = 'test';
  process.env.SEED_DEMO = 'false';
  const { createDatabase } = require('../dist/databaseAdapter.js');
  const adapter = createDatabase(':memory:', process.env.DATABASE_URL);
  const bound = adapter.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get('coin_transactions');
  const literal = adapter.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='coin_transactions'").get();
  assert.equal(typeof bound?.sql, 'string');
  assert.equal(literal?.sql, bound.sql, 'Literal table lookup must match parameterized metadata lookup');
  assert.ok(literal.sql.includes("'mail_send'"));
  assert.equal(adapter.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='unknown_table'").get(), undefined);
  for (const table of ['messages', 'message_media']) {
    assert.equal(typeof adapter.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table)?.sql, 'string');
  }

  const modulePath = require.resolve('../dist/database.js');
  const boot = () => {
    delete require.cache[modulePath];
    return require(modulePath).db;
  };
  let db = boot();
  const epochMigration = 'postgres_epoch_milliseconds_bigint_v1';
  const epochAlters = () => statements.filter(sql => /^ALTER TABLE \w+ ALTER COLUMN \w+ TYPE BIGINT$/i.test(sql));
  assert.ok(db.prepare('SELECT 1 FROM schema_migrations WHERE name=?').get(epochMigration));
  assert.deepEqual(epochAlters(), [
    'ALTER TABLE call_invitations ALTER COLUMN expires_at TYPE BIGINT',
    'ALTER TABLE push_deliveries ALTER COLUMN expires_at TYPE BIGINT',
    'ALTER TABLE push_deliveries ALTER COLUMN next_attempt_at TYPE BIGINT',
  ]);
  assert.ok(db.prepare("SELECT 1 FROM schema_migrations WHERE name=?").get('mail_pricing_v1'));
  assert.ok(store.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mail_send_history'").get());
  assert.equal(statements.some(sql => /DROP TABLE coin_transactions\b/i.test(sql)), false, 'Current PostgreSQL coin schema must not trigger a SQLite rebuild');
  db.prepare('INSERT INTO users(id,bloom_id,name,gender,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run('startup-user', 'startup-bloom', 'Startup Test', 'Man', '2026-01-01', '2026-01-01');
  db.prepare('INSERT INTO coin_transactions(id,user_id,type,created_at) VALUES (?,?,?,?)')
    .run('preserved-transaction', 'startup-user', 'purchase', '2026-01-01');

  const before = db.prepare('SELECT count(*) AS n FROM schema_migrations').get().n;
  db = boot();
  assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get().n, before, 'Restart must not rerun completed migrations');
  assert.equal(epochAlters().length, 3, 'Restart must not repeat column alterations');
  assert.ok(db.prepare('SELECT 1 FROM coin_transactions WHERE id=?').get('preserved-transaction'), 'Existing financial records must survive restart');

  // Reproduce a deployment where base tables exist but the mail migration has
  // not completed yet, as in the reported Render crash.
  db.prepare('DELETE FROM schema_migrations WHERE name=?').run('mail_pricing_v1');
  store.exec('DROP TABLE mail_send_history');
  db = boot();
  assert.ok(db.prepare('SELECT 1 FROM schema_migrations WHERE name=?').get('mail_pricing_v1'));
  assert.ok(db.prepare('SELECT 1 FROM coin_transactions WHERE id=?').get('preserved-transaction'));

  assert.throws(db.transaction(() => {
    db.prepare('INSERT INTO schema_migrations(name) VALUES (?)').run('rollback-regression');
    throw new Error('deliberate rollback');
  }), /deliberate rollback/);
  assert.equal(db.prepare('SELECT 1 FROM schema_migrations WHERE name=?').get('rollback-regression'), undefined);

  // Exercise the actual API handlers through the adapter: SQLite named bindings
  // used to reach PostgreSQL unchanged in each of these four routes.
  const { tokenHash, CHAT_LIFETIME_MS } = require('../dist/database.js');
  const { api } = require('../dist/api.js');
  db.prepare('DELETE FROM users WHERE is_demo=1').run();
  const timestamp = new Date(Date.now() - 60000).toISOString();
  const emptyChatTimestamp = new Date(Date.now() - 30000).toISOString();
  const latestMessageTimestamp = new Date(Date.now() - 10000).toISOString();
  const insertUser = db.prepare('INSERT INTO users(id,token_hash,bloom_id,name,gender,is_demo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)');
  for (const user of ['viewer', 'available', 'blocked', 'blocker', 'friend', 'partner', 'demo']) {
    insertUser.run(user, tokenHash(user), `bloom-${user}`, user, 'Man', Number(user === 'demo'), timestamp, timestamp);
  }
  db.prepare('INSERT INTO blocks(user_id,blocked_id,created_at) VALUES (?,?,?)').run('viewer', 'blocked', timestamp);
  db.prepare('INSERT INTO blocks(user_id,blocked_id,created_at) VALUES (?,?,?)').run('blocker', 'viewer', timestamp);
  db.prepare('INSERT INTO friends(user_id,friend_id,created_at,approved_at) VALUES (?,?,?,?)').run('viewer', 'friend', timestamp, timestamp);
  const insertChat = db.prepare('INSERT INTO conversations(id,user_a,user_b,created_at) VALUES (?,?,?,?)');
  insertChat.run('chat-a', 'viewer', 'partner', timestamp);
  insertChat.run('chat-b', 'friend', 'viewer', timestamp);
  insertChat.run('chat-empty', 'viewer', 'partner', emptyChatTimestamp);
  insertChat.run('unrelated', 'friend', 'partner', timestamp);
  insertChat.run('expired', 'viewer', 'available', new Date(Date.now() - CHAT_LIFETIME_MS - 60000).toISOString());
  const insertMessage = db.prepare("INSERT INTO messages(id,conversation_id,sender_id,type,text,created_at) VALUES (?,?,?,'text',?,?)");
  insertMessage.run('incoming', 'chat-a', 'partner', 'Hello', latestMessageTimestamp);
  insertMessage.run('outgoing', 'chat-b', 'viewer', 'Sent', timestamp);

  // Reproduce the reported expiry query with an epoch value beyond int32.
  const milliseconds = 1798482828111;
  const expiresAt = milliseconds + 35000;
  assert.ok(milliseconds > 2147483647);
  db.prepare('INSERT INTO call_invitations(conversation_id,call_id,sender_id,recipient_id,mode,expires_at) VALUES (?,?,?,?,?,?)')
    .run('chat-a', 'call-test', 'partner', 'viewer', 'Voice', expiresAt);
  const activeCall = () => db.prepare('SELECT call_id,expires_at FROM call_invitations WHERE conversation_id=? AND expires_at>?').get('chat-a', milliseconds);
  assert.deepEqual(activeCall(), { call_id: 'call-test', expires_at: expiresAt });
  assert.equal(db.prepare('SELECT call_id FROM call_invitations WHERE expires_at>?').get(expiresAt), undefined);
  db.prepare("INSERT INTO notifications(id,user_id,kind,title,body,created_at) VALUES (?,?,'incoming_call','Call','Call',?)")
    .run('epoch-notification', 'viewer', timestamp);
  db.prepare("INSERT INTO push_devices(token,user_id,platform,updated_at) VALUES (?,?,'android',?)").run('epoch-device', 'viewer', timestamp);
  db.prepare("INSERT INTO push_deliveries(id,notification_id,token,data,expires_at,next_attempt_at) VALUES (?,?,?,'{}',?,?)")
    .run('epoch-delivery', 'epoch-notification', 'epoch-device', expiresAt, milliseconds);
  const dueDelivery = () => db.prepare('SELECT expires_at,next_attempt_at FROM push_deliveries WHERE next_attempt_at<=? AND expires_at>?').get(milliseconds, milliseconds);
  assert.deepEqual(dueDelivery(), { expires_at: expiresAt, next_attempt_at: milliseconds });
  // Simulate an existing deployment upgrading with queued records intact.
  db.prepare('DELETE FROM schema_migrations WHERE name=?').run(epochMigration);
  db = boot();
  assert.equal(epochAlters().length, 6);
  assert.deepEqual(activeCall(), { call_id: 'call-test', expires_at: expiresAt });
  assert.deepEqual(dueDelivery(), { expires_at: expiresAt, next_attempt_at: milliseconds });
  db = boot();
  assert.equal(epochAlters().length, 6, 'The upgrade must remain repeat-safe');
  db.prepare('DELETE FROM users WHERE is_demo=1 AND id<>?').run('demo');

  const app = express();
  app.use(api);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async route => {
      const response = await fetch(base + route, { headers: { authorization: 'Bearer viewer' } });
      assert.equal(response.status, 200, `${route} must succeed through the PostgreSQL adapter`);
      return response.json();
    };
    for (const mode of ['test', 'production']) {
      process.env.NODE_ENV = mode;
      // Request middleware removes the expired chat, making available discoverable.
      const discoverable = ['available', 'startup-user', ...(mode === 'test' ? ['demo'] : [])];
      const people = (await get('/people')).people.map(user => user.id).sort();
      assert.deepEqual(people, discoverable.sort(), 'People excludes existing conversations and approved friends');
      const nearby = (await get('/people/nearby')).people.map(user => user.id).sort();
      assert.deepEqual(nearby, [...discoverable, 'friend', 'partner'].sort(), 'Nearby excludes self and blocks in both directions');
      const cards = (await get('/dating/cards')).cards.map(user => user.id).sort();
      assert.deepEqual(cards, nearby, 'Dating cards bind the viewer in every exclusion');
      const conversations = (await get('/conversations')).conversations;
      assert.deepEqual(conversations.map(chat => chat.id), ['chat-a', 'chat-empty', 'chat-b'], 'Current conversations sort by latest message, falling back to creation time for empty chats');
      const first = conversations.find(chat => chat.id === 'chat-a');
      assert.equal(first.partner.id, 'partner');
      assert.equal(first.lastMessage, 'Hello');
      assert.equal(first.unreadCount, 1);
      assert.equal(first.updatedAt, latestMessageTimestamp);
      const empty = conversations.find(chat => chat.id === 'chat-empty');
      assert.equal(empty.lastMessage, null);
      assert.equal(empty.updatedAt, emptyChatTimestamp);
      assert.equal(empty.unreadCount, 0);
      const second = conversations.find(chat => chat.id === 'chat-b');
      assert.equal(second.partner.id, 'friend');
      assert.equal(second.unreadCount, 0);
    }
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  console.log('PostgreSQL adapter: startup, bigint expiry migration, millisecond values, preservation, rollback, people, nearby, dating cards and conversations passed (test and production).');
} finally {
  Module._load = originalLoad;
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  store.close();
  const resolved = path.resolve(dir);
  if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) || !path.basename(resolved).startsWith('bloom-postgres-startup-')) {
    throw new Error('Refusing to remove an unexpected test directory');
  }
  rmSync(resolved, { recursive: true, force: true });
}
