import type { DatabaseAdapter } from './databaseAdapter.js';

export function migrateVideoMessages(db: DatabaseAdapter) {
  const sql = (name: string) => (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(name) as { sql: string }).sql;
  const messagesNeedUpdate = !sql('messages').includes("'video'");
  const mediaNeedUpdate = !sql('message_media').includes("'video/mp4'");
  if (!messagesNeedUpdate && !mediaNeedUpdate) return;
  // Disable cascading deletes only for this atomic table replacement; retain all child rows.
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      if (messagesNeedUpdate) {
        db.exec(`CREATE TABLE messages_video_upgrade (
          id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK(type IN ('text','image','video','location','points','call')),
          text TEXT NOT NULL, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL,
          one_view INTEGER NOT NULL DEFAULT 0, viewed_at TEXT
        );
        INSERT INTO messages_video_upgrade SELECT id,conversation_id,sender_id,type,text,metadata,created_at,one_view,viewed_at FROM messages;
        DROP TABLE messages;
        ALTER TABLE messages_video_upgrade RENAME TO messages;
        CREATE INDEX messages_conversation_idx ON messages(conversation_id,created_at ASC);`);
      }
      if (mediaNeedUpdate) {
        db.exec(`CREATE TABLE message_media_video_upgrade (
          message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
          mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm')),
          bytes BLOB NOT NULL
        );
        INSERT INTO message_media_video_upgrade SELECT message_id,mime,bytes FROM message_media;
        DROP TABLE message_media;
        ALTER TABLE message_media_video_upgrade RENAME TO message_media;`);
      }
      if (['messages', 'message_media', 'one_view_payloads'].some(table => (db.pragma(`foreign_key_check(${table})`) as unknown[]).length)) throw new Error('Video migration foreign key check failed');
    })();
  } finally { db.pragma('foreign_keys = ON'); }
}
