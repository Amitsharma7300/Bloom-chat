import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
const source = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const sockets = [], timers = [], eventsA = [], eventsB = [];
let foreground;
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
  exports, WebSocket: Socket, process: { env: { EXPO_PUBLIC_API_URL: 'http://test' } }, __DEV__: false,
  setTimeout: callback => { timers.push(callback); return timers.length; }, clearTimeout: () => {},
  require: name => name === 'react-native' ? { Platform: { OS: 'android' }, AppState: { addEventListener: (_, callback) => { foreground = callback; return { remove() {} }; } } } : name === 'expo-secure-store' ? { getItemAsync: async () => 'token', deleteItemAsync: async () => {} } : {},
});
const a = exports.connectRealtime(event => eventsA.push(event));
const b = exports.connectRealtime(event => eventsB.push(event));
await new Promise(resolve => setImmediate(resolve));
assert.equal(sockets.length, 1, 'Screens must share one native socket');
let socket = sockets[0]; socket.readyState = 1; socket.onopen();
socket.onmessage({ data: JSON.stringify({ type: 'connected' }) });
socket.onmessage({ data: JSON.stringify({ type: 'directory.changed' }) });
assert.equal(eventsA.filter(e => e.type === 'directory.changed').length, 1);
assert.equal(eventsB.filter(e => e.type === 'directory.changed').length, 1);
a(); assert.equal(socket.readyState, 1, 'Leaving one screen must not disconnect other subscribers');
exports.sendRealtime({ type: 'typing.start' }); assert.equal(socket.sent.length, 1);
foreground('active'); assert.ok(eventsB.some(e => e.type === 'app.active'));
socket.close();
assert.ok(eventsB.some(e => e.type === 'disconnected'));
timers.shift()(); await new Promise(resolve => setImmediate(resolve));
assert.equal(sockets.length, 2, 'A dropped connection must reconnect');
socket = sockets[1]; socket.readyState = 1; socket.onopen();
socket.onmessage({ data: JSON.stringify({ type: 'connected' }) });
assert.equal(eventsB.filter(e => e.type === 'connected').length, 2);
await exports.clearApiSession(); assert.equal(socket.readyState, 3);
assert.equal(timers.length, 0, 'Cleared account must never reconnect');
b();
console.log('Realtime connection: shared socket, fanout, screen cleanup, foreground refresh, reconnect and reset isolation passed.');
