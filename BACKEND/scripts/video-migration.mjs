import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrateVideoMessages } from '../dist/messageMediaMigration.js';
const db = new Database(':memory:');
try {
  db.pragma('foreign_keys = ON');
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('u');
    CREATE TABLE conversations(id TEXT PRIMARY KEY); INSERT INTO conversations VALUES ('c');
    CREATE TABLE messages(id TEXT PRIMARY KEY, conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT REFERENCES users(id) ON DELETE CASCADE, type TEXT CHECK(type IN ('text','image')), text TEXT,
      metadata TEXT, created_at TEXT, one_view INTEGER, viewed_at TEXT);
    CREATE INDEX messages_conversation_idx ON messages(conversation_id,created_at);
    CREATE TABLE one_view_payloads(message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,text TEXT,metadata TEXT);
    CREATE TABLE message_media(message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,mime TEXT CHECK(mime IN ('image/png')),bytes BLOB);
    INSERT INTO messages VALUES ('m','c','u','image','','{}','now',1,NULL);
    INSERT INTO one_view_payloads VALUES ('m','secret','{}');
    INSERT INTO message_media VALUES ('m','image/png',X'010203');`);
  migrateVideoMessages(db);
  migrateVideoMessages(db);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(db.prepare('SELECT text FROM one_view_payloads').get().text, 'secret');
  assert.equal(db.prepare('SELECT hex(bytes) AS bytes FROM message_media').get().bytes, '010203');
  assert.equal(db.prepare('SELECT one_view FROM messages').get().one_view, 1);
  db.exec("INSERT INTO messages VALUES ('v','c','u','video','Video','{}','now',0,NULL); INSERT INTO message_media VALUES ('v','video/mp4',X'010203')");
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  db.exec("DELETE FROM conversations WHERE id='c'");
  assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM message_media').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM one_view_payloads').get().n, 0);
  console.log('Video schema upgrade: existing messages/media retained, repeat-safe, foreign keys and cascades passed.');
} finally { db.close(); }
