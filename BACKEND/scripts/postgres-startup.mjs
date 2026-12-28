// Exercise the real PostgreSQL adapter and complete startup migrations without
// connecting to a live database. Only the pg-native transport is substituted.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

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
  console.log('PostgreSQL adapter startup: literal/bound metadata, fresh schema, restart, interrupted mail migration, record preservation and rollback passed.');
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
