import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
async function harness(status = 204) {
  let token = 'old-token', requests = [], deleted = 0;
  const sockets = [];
  const secureStore = { getItemAsync: async () => token, deleteItemAsync: async () => { token = null; deleted++; } };
  class Socket {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor() { sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  }
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: name => name === 'react-native' ? { Platform: { OS: 'android' } } : name === 'expo-secure-store' ? secureStore : {},
    process: { env: { EXPO_PUBLIC_API_URL: 'http://test.local' } }, __DEV__: false,
    WebSocket: Socket, AbortController, setTimeout, clearTimeout,
    fetch: async (url, init) => {
      requests.push({ url, ...init });
      if (status === 0) throw new Error('offline');
      return { ok: status === 204, status, json: async () => ({ error: 'Test rejection' }) };
    },
  });
  exports.connectRealtime(() => {});
  await new Promise(resolve => setImmediate(resolve));
  const socket = sockets[0]; socket.readyState = 1; socket.onopen();
  return { api: exports, socket, sockets, requests, get token() { return token; }, get deleted() { return deleted; } };
}
for (const status of [0, 400, 500]) {
  const h = await harness(status);
  await assert.rejects(h.api.deleteAnonymousProfile());
  assert.equal(h.token, 'old-token', 'Failed deletion retains the account session');
  assert.equal(h.socket.readyState, 1, 'Failed deletion keeps realtime available');
  assert.equal(h.deleted, 0);
  await h.api.clearApiSession();
}
for (const status of [204, 401]) {
  const h = await harness(status);
  await h.api.deleteAnonymousProfile();
  assert.equal(h.token, null, 'Success or already-deleted retry clears secure storage');
  assert.equal(h.socket.readyState, 3);
  assert.equal(h.requests[0].method, 'DELETE');
  assert.deepEqual(JSON.parse(h.requests[0].body), { confirmation: 'RESET_ANONYMOUS_PROFILE' });
  assert.equal(h.requests[0].headers.Authorization, 'Bearer old-token');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.sockets.length, 1, 'Disposed realtime must not reopen');
}
// Reset removes onboarding and privacy preferences while preserving unrelated storage keys.
const registration = await readFile(new URL('../src/lib/registration.ts', import.meta.url), 'utf8');
const keys = new Map(['@bloom/registered-gender', '@bloom/gender-do-not-ask', 'bloom.legal.accepted', 'bloom.privacy.capture_guard.v1', 'unrelated'].map(key => [key, 'saved']));
const registrationExports = {};
vm.runInNewContext(ts.transpileModule(registration, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, {
  exports: registrationExports,
  require: () => ({ multiRemove: async removed => { removed.forEach(key => keys.delete(key)); } }),
});
await registrationExports.clearRegistration();
assert.deepEqual([...keys.keys()], ['unrelated']);
console.log(JSON.stringify({ ok: true, failedDeletionRetainsSession: true, retryAfterDeletion: true, realtimeClosed: true, onboardingCleared: true }));
