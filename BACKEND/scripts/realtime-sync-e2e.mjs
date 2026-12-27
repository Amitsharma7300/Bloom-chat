import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-live-sync-'));
const port = 9300 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
const sockets = [];
const server = spawn(process.execPath, ['dist/index.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, NODE_ENV: 'production', PUSH_ENABLED: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = ''; server.stderr.on('data', chunk => { output += chunk; });
async function api(route, method = 'GET', body, token) {
  const result = await fetch(base + '/api/v1' + route, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = result.status === 204 ? null : await result.json();
  assert.ok(result.ok, `${method} ${route}: ${result.status} ${JSON.stringify(data)}`);
  assert.match(result.headers.get('cache-control'), /no-store/);
  return data;
}
async function connect(token) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
  const events = [];
  socket.on('message', raw => events.push(JSON.parse(raw.toString())));
  sockets.push(socket);
  await once(socket, 'open');
  await wait(() => events.some(e => e.type === 'connected'));
  return { socket, events };
}
async function wait(predicate) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
  throw new Error('Realtime change did not arrive: ' + output);
}
const session = gender => api('/sessions', 'POST', { termsAccepted: true, gender });
try {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + '/health')).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const a = await session('Man'), b = await session('Woman');
  const sa = await connect(a.token), sb = await connect(b.token);
  sa.events.length = 0; sb.events.length = 0;
  const c = await session('Man');
  await wait(() => sa.events.some(e => e.type === 'directory.changed') && sb.events.some(e => e.type === 'directory.changed'));
  const pa = await api('/people', 'GET', null, a.token), pb = await api('/people', 'GET', null, b.token);
  assert.ok(pa.people.some(p => p.id === c.user.id)); assert.ok(pb.people.some(p => p.id === c.user.id));
  assert.equal(pa.people.length, 2); assert.equal(pb.people.length, 2);
  sa.events.length = 0; sb.events.length = 0;
  const sc = await connect(c.token);
  await wait(() => sa.events.some(e => e.type === 'directory.changed'));
  assert.equal((await api('/people', 'GET', null, a.token)).people.find(p => p.id === c.user.id).online, true);
  sa.events.length = 0;
  await api('/me', 'PATCH', { name: 'Live Updated' }, c.token);
  await wait(() => sa.events.some(e => e.type === 'directory.changed'));
  assert.equal((await api(`/users/${c.user.id}/profile`, 'GET', null, a.token)).profile.name, 'Live Updated');
  sa.events.length = 0; sc.socket.close(); await once(sc.socket, 'close');
  await wait(() => sa.events.some(e => e.type === 'directory.changed'));
  assert.equal((await api('/people', 'GET', null, b.token)).people.find(p => p.id === c.user.id).online, false);
  sb.events.length = 0;
  await api('/mail', 'POST', { recipientId: b.user.id, subject: 'Realtime subject', body: 'Realtime mail' }, a.token);
  await wait(() => sb.events.some(e => e.type === 'mail.received') && sb.events.some(e => e.type === 'data.changed'));
  const mailNotice = (await api('/notifications', 'GET', null, b.token)).notifications.find(n => n.kind === 'general_mail');
  sb.events.length = 0;
  const secondB = await connect(b.token); secondB.events.length = 0;
  await api(`/notifications/${mailNotice.id}/read`, 'PATCH', null, b.token);
  await wait(() => secondB.events.some(e => e.type === 'data.changed'));
  await api(`/friends/${b.user.id}`, 'POST', {}, a.token);
  await api(`/friend-requests/${a.user.id}/accept`, 'POST', {}, b.token);
  const conversation = await api('/conversations', 'POST', { partnerId: b.user.id }, a.token);
  const secondA = await connect(a.token);
  for (const client of [sa, sb, secondA, secondB]) client.events.length = 0;
  const sentMessage = await api(`/conversations/${conversation.conversationId}/messages`, 'POST', { type: 'text', text: 'Live across devices', oneView: true }, a.token);
  await wait(() => [sa, sb, secondA, secondB].every(client => client.events.some(e => e.type === 'message.created' && e.message.id === sentMessage.message.id)));
  assert.ok(!sa.events.some(e => e.type === 'data.changed'), 'Chat updates must not reload unrelated screens');
  await api(`/conversations/${conversation.conversationId}/messages/${sentMessage.message.id}/view`, 'POST', {}, b.token);
  await wait(() => secondB.events.some(e => e.type === 'message.viewed' && e.messageId === sentMessage.message.id));
  sa.events.length = 0;
  await api(`/mail/${mailNotice.referenceId}`, 'DELETE', null, b.token);
  await wait(() => sa.events.some(e => e.type === 'data.changed'));
  sa.events.length = 0; sb.events.length = 0;
  await api('/me', 'DELETE', { confirmation: 'RESET_ANONYMOUS_PROFILE' }, c.token);
  await wait(() => sa.events.some(e => e.type === 'user.deleted' && e.userId === c.user.id) && sb.events.some(e => e.type === 'user.deleted' && e.userId === c.user.id));
  for (const viewer of [a, b]) assert.ok(!(await api('/people', 'GET', null, viewer.token)).people.some(p => p.id === c.user.id));
  assert.equal((await fetch(base + `/api/v1/users/${c.user.id}/profile`, { headers: { authorization: `Bearer ${a.token}` } })).status, 404);
  const d = await session('Woman');
  assert.ok((await api('/people', 'GET', null, a.token)).people.some(p => p.id === d.user.id));
  const reconnect = await connect(a.token);
  assert.ok(reconnect.events.some(e => e.type === 'connected'));
  // Generic directory events contain no profile, location or account secrets.
  for (const event of sa.events.filter(e => e.type === 'directory.changed')) assert.deepEqual(Object.keys(event).sort(), ['at', 'type']);
  console.log('Realtime E2E passed: two viewers, registration, presence, profile edits, offline state, mail, read across devices, deletion, replacement identity and reconnect.');
} finally {
  for (const socket of sockets) socket.terminate();
  const done = once(server, 'exit'); server.kill('SIGTERM'); await done;
  await rm(dir, { recursive: true, force: true });
}
