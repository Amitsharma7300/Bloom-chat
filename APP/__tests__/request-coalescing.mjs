import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
const source = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
let token = 'a'; const reads = [];
const exports = {};
vm.runInNewContext(compiled, {
  exports, AbortController, setTimeout, clearTimeout, process: { env: { EXPO_PUBLIC_API_URL: 'http://test' } }, __DEV__: false,
  require: name => name === 'react-native' ? { Platform: { OS: 'android' } } : name === 'expo-secure-store' ? { getItemAsync: async () => token } : {},
  fetch: async (url, init) => {
    if (init.method === 'PATCH') return { ok: true, status: 200, json: async () => ({ readAt: 'now' }) };
    return new Promise(resolve => reads.push({ url, auth: init.headers.Authorization, resolve: data => resolve({ ok: true, status: 200, json: async () => ({ people: data }) }) }));
  },
});
const tick = () => new Promise(resolve => setImmediate(resolve));
const first = exports.getPeople(), duplicate = exports.getPeople(); await tick();
assert.equal(reads.length, 1, 'Concurrent identical reads must share one request');
reads[0].resolve(['first']); assert.deepEqual(await first, await duplicate);
const fresh = exports.getPeople(); await tick(); assert.equal(reads.length, 2, 'Completed reads must not cache stale data');
await exports.markNotificationRead('notice');
const afterWrite = exports.getPeople(); await tick(); assert.equal(reads.length, 3, 'Mutation must invalidate pending read reuse');
token = 'b'; const anotherAccount = exports.getPeople(); await tick(); assert.equal(reads.length, 4);
assert.equal(reads[3].auth, 'Bearer b');
reads[1].resolve(['old']); reads[2].resolve(['new']); reads[3].resolve(['other-account']);
assert.equal((await fresh)[0], 'old'); assert.equal((await afterWrite)[0], 'new'); assert.equal((await anotherAccount)[0], 'other-account');
console.log('Requests: simultaneous reads coalesced, no stale cache, write invalidation and account isolation passed.');
