import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../src/lib/notificationTarget.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { notificationTarget } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
assert.equal(notificationTarget({ userId: 'old', kind: 'friend_request' }, 'current'), null);
assert.equal(notificationTarget({}, 'current'), null);
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'dating_like', id: 'notice' }, 'u'), { screen: 'liked', notificationId: 'notice' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'general_mail', referenceId: 'mail', notificationId: 'push-notice' }, 'u'), { screen: 'mailbox', mailId: 'mail', notificationId: 'push-notice' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'chat_message', referenceId: 'chat-1' }, 'u'), { screen: 'conversation', conversationId: 'chat-1' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'general_mail', referenceId: 'mail-1' }, 'u'), { screen: 'mailbox', mailId: 'mail-1' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'creator_mail', referenceId: 'mail-2' }, 'u'), { screen: 'creator_mailbox', mailId: 'mail-2' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'chat_message', conversationId: '' }, 'u'), { screen: 'chats' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'incoming_call', conversationId: 'chat', callId: 'call' }, 'u'), { screen: 'conversation', conversationId: 'chat', callId: 'call' });
assert.deepEqual(notificationTarget({ userId: 'u', kind: 'chat_message', conversationId: 123 }, 'u'), { screen: 'chats' });
for (const [kind, screen] of Object.entries({ friend_request: 'requests', friend_accepted: 'chats', dating_like: 'liked', dating_mutual: 'liked', general_mail: 'mailbox', creator_mail: 'creator_mailbox', coins_received: 'wallet', creator_update: 'creator', withdrawal_update: 'wallet', purchase_confirmed: 'wallet', unknown_future_type: 'notifications' })) {
  assert.deepEqual(notificationTarget({ userId: 'u', kind }, 'u'), { screen });
}
console.log('Notification navigation passed: account isolation, cold-start destinations, call payloads and invalid payload fallback.');
