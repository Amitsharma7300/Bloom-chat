import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await mkdtemp(path.join(os.tmpdir(), 'bloom-profile-e2e-'));
const port = 7200 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}/api/v1`;
const server = spawn(process.execPath, ['dist/index.js'], { env: { ...process.env, NODE_ENV: 'test', DATA_DIR: dir, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
server.stderr.on('data', chunk => { output += chunk; });
async function call(route, method = 'GET', body, token) {
  const response = await fetch(base + route, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try { ready = (await fetch(`http://127.0.0.1:${port}/health`)).ok; if (ready) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Server did not start: ${output}`);
  const { data: session } = await call('/sessions', 'POST', { termsAccepted: true, gender: 'Woman' });
  const token = session.token;
  assert.equal(session.user.appMode, 'user');
  assert.equal(session.user.ageConfirmed, false);
  assert.equal(session.user.pictureSelected, false);
  assert.equal(session.user.nameConfirmed, false);
  assert.equal((await call('/me/mode', 'PATCH', { mode: 'creator' })).status, 401);
  assert.equal((await call('/me/mode', 'PATCH', { mode: 'admin' }, token)).status, 400);
  let updated = await call('/me/mode', 'PATCH', { mode: 'creator' }, token);
  assert.equal(updated.data.user.appMode, 'creator');
  assert.equal(updated.data.user.isCreator, false);
  assert.equal((await call('/creator/apply', 'POST', { biometricConsent: true }, token)).status, 403);
  assert.equal((await call('/me', 'PATCH', { age: 24 }, token)).status, 400);
  assert.equal((await call('/me', 'PATCH', { ageConfirmed: true }, token)).status, 400);
  for (const age of [17, 121, 24.5, '24']) assert.equal((await call('/me', 'PATCH', { age, ageConfirmed: true }, token)).status, 400);
  updated = await call('/me', 'PATCH', { name: 'Asha', age: 24, ageConfirmed: true, interests: ['Art', 'Hiking'] }, token);
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.ageConfirmed, true);
  assert.equal(updated.data.user.nameConfirmed, true);
  assert.deepEqual(updated.data.user.interests, ['Art', 'Hiking']);
  assert.equal((await call('/me/picture', 'PATCH', { picture: 'https://example.com/photo.jpg' }, token)).status, 400);
  assert.equal((await call('/me/picture', 'PATCH', { picture: 'bloom-avatar://man/0' }, token)).status, 400);
  assert.equal((await call('/me/picture', 'PATCH', { picture: 'data:image/jpeg;base64,' + Buffer.alloc(100).toString('base64') }, token)).status, 400);
  assert.equal((await call('/me/picture', 'PATCH', { picture: 'data:image/png;base64,' + Buffer.alloc(2_000_001).toString('base64') }, token)).status, 400);
  updated = await call('/me/picture', 'PATCH', { picture: 'bloom-avatar://woman/1' }, token);
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.pictureSelected, true);
  for (const [account, gender] of [[session, 'woman'], [(await call('/sessions', 'POST', { termsAccepted: true, gender: 'Man' })).data, 'man']]) {
    const count = gender === 'man' ? 14 : 10;
    for (let index = 0; index < count; index++) {
      const avatar = `bloom-avatar://${gender}/${index}`;
      const selected = await call('/me/picture', 'PATCH', { picture: avatar }, account.token);
      assert.equal(selected.status, 200, `Avatar ${index + 1} must be selectable for ${gender}`);
      assert.equal(selected.data.user.avatar, avatar);
      assert.equal((await call('/me', 'GET', null, account.token)).data.user.avatar, avatar, 'Selected avatar must persist');
    }
    for (const invalid of [`bloom-avatar://${gender}/${count}`, `bloom-avatar://${gender}/-1`, `bloom-avatar://${gender}/01`, `bloom-avatar://${gender}/x`]) {
      assert.equal((await call('/me/picture', 'PATCH', { picture: invalid }, account.token)).status, 400);
    }
  }
  // A real 1x1 PNG fixture exercises image validation and persistent upload.
  const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=';
  updated = await call('/me/picture', 'PATCH', { picture }, token);
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.avatar, picture);
  for (const theme of ['dark', 'light']) {
    assert.equal((await call('/me/preferences', 'PATCH', { theme }, token)).data.user.theme, theme);
    assert.equal((await call('/me', 'GET', null, token)).data.user.theme, theme);
  }
  const saved = (await call('/me', 'GET', null, token)).data.user;
  assert.equal(saved.age, 24); assert.equal(saved.ageConfirmed, true); assert.equal(saved.avatar, picture); assert.equal(saved.appMode, 'creator');
  const { data: other } = await call('/sessions', 'POST', { termsAccepted: true, gender: 'Man' });
  assert.equal((await call('/me', 'GET', null, other.token)).data.user.pictureSelected, false);
  assert.equal((await call('/creator/withdrawals', 'POST', { coins: 100, clientRequestId: 'profile-test-withdrawal' }, token)).status, 403);
  assert.equal((await call('/me/mode', 'PATCH', { mode: 'user' }, token)).data.user.appMode, 'user');
  assert.deepEqual((await call('/me', 'PATCH', { interests: [] }, token)).data.user.interests, []);
  // Sent and Received are separate views of the same authenticated pending requests.
  assert.equal((await call(`/friends/${other.user.id}`, 'POST', {}, token)).status, 201);
  const sent = (await call('/friend-requests', 'GET', null, token)).data;
  const received = (await call('/friend-requests', 'GET', null, other.token)).data;
  assert.deepEqual(sent.outgoing, [other.user.id]);
  assert.equal(sent.outgoingProfiles[0].id, other.user.id);
  assert.equal(sent.outgoingProfiles[0].name, other.user.name);
  assert.equal(sent.incoming.length, 0);
  assert.equal(received.outgoingProfiles.length, 0);
  assert.equal(received.incoming[0].id, session.user.id);
  const senderView = (await call(`/users/${other.user.id}/profile`, 'GET', null, token)).data.profile;
  const receiverView = (await call(`/users/${session.user.id}/profile`, 'GET', null, other.token)).data.profile;
  assert.equal(senderView.friendPending, true, 'Sender must see Request Sent');
  assert.equal(senderView.friendIncoming, false);
  assert.equal(receiverView.friendPending, false);
  assert.equal(receiverView.friendIncoming, true, 'Receiver must be able to accept from the sender profile');
  const crossed = await call(`/friends/${session.user.id}`, 'POST', {}, other.token);
  assert.equal(crossed.status, 409, 'Reverse Add Friend must not create a second request');
  assert.equal(crossed.data.code, 'FRIEND_REQUEST_RECEIVED');
  assert.deepEqual((await call('/friend-requests', 'GET', null, other.token)).data.outgoing, []);
  assert.equal((await call(`/friend-requests/${session.user.id}`, 'DELETE', null, other.token)).status, 204);
  assert.equal((await call('/friend-requests', 'GET', null, token)).data.outgoingProfiles.length, 0);
  await call(`/friends/${other.user.id}`, 'POST', {}, token);
  await call(`/friends/${other.user.id}`, 'DELETE', null, token);
  assert.equal((await call('/friend-requests', 'GET', null, token)).data.outgoingProfiles.length, 0);
  assert.equal((await call('/friend-requests', 'GET', null, other.token)).data.incoming.length, 0);
  const cancelledView = (await call(`/users/${session.user.id}/profile`, 'GET', null, other.token)).data.profile;
  assert.equal(cancelledView.friendPending, false);
  assert.equal(cancelledView.friendIncoming, false);
  await call(`/friends/${other.user.id}`, 'POST', {}, token);
  assert.equal((await call(`/friend-requests/${session.user.id}/accept`, 'POST', {}, other.token)).status, 200);
  assert.equal((await call(`/friend-requests/${session.user.id}/accept`, 'POST', {}, other.token)).status, 200, 'Retrying acceptance must be idempotent');
  for (const [viewer, target] of [[session, other], [other, session]]) {
    const profile = (await call(`/users/${target.user.id}/profile`, 'GET', null, viewer.token)).data.profile;
    assert.equal(profile.isFriend, true, 'Both profiles must show Chat after acceptance');
    assert.equal(profile.friendPending, false);
    assert.equal(profile.friendIncoming, false);
    const requests = (await call('/friend-requests', 'GET', null, viewer.token)).data;
    assert.equal(requests.incoming.length, 0); assert.equal(requests.outgoing.length, 0);
  }
  assert.equal((await call('/notifications', 'GET', null, token)).data.notifications.filter(item => item.kind === 'friend_accepted').length, 1, 'Acceptance retries must not duplicate notifications');
  console.log(JSON.stringify({ ok: true, defaults: true, modePersistence: true, approvalNotBypassed: true, ageValidation: true, avatarSelection: true, photoValidation: true, uploadPersistence: true, themePersistence: true, interestUpdates: true, userIsolation: true }));
} finally {
  const stopped = new Promise(resolve => server.once('exit', resolve)); server.kill('SIGTERM'); await stopped;
  await rm(dir, { recursive: true, force: true });
}
