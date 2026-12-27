import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const source = await readFile(new URL('../src/lib/callAudio.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function load(native) {
  const exports = {};
  vm.runInNewContext(compiled, { exports, Error, require: () => ({ Platform: { OS: 'android' }, NativeModules: native ? { CallAudioModule: native } : {} }) });
  return exports;
}
const calls = [];
let route = 'earpiece';
const native = {
  startCallAudio: async speaker => { calls.push(['start', speaker]); route = speaker ? 'speaker' : 'earpiece'; return { route, switched: true }; },
  setAudioRoute: async target => { calls.push(['route', target]); route = target; return { route, switched: true }; },
  getAudioState: async () => ({ route, switched: true }),
  stopCallAudio: async () => { calls.push(['stop']); return true; },
};
const audio = load(native);
assert.equal((await audio.startCallAudio('Voice', false)).route, 'earpiece');
assert.equal((await audio.setAudioRoute('speaker')).route, 'speaker');
assert.equal((await audio.getAudioState()).route, 'speaker');
assert.equal((await audio.setAudioRoute('earpiece')).route, 'earpiece');
assert.equal((await audio.startCallAudio('Video', true)).route, 'speaker');
await audio.stopCallAudio();
assert.ok(calls.some(call => call[0] === 'stop'));
const rejected = load({ setAudioRoute: async () => ({ route: 'earpiece', switched: false }) });
assert.equal((await rejected.setAudioRoute('speaker')).switched, false);
assert.equal((await rejected.setAudioRoute('speaker')).route, 'earpiece');
await assert.rejects(load().setAudioRoute('speaker'), /updated native app/);
await assert.rejects(load().startCallAudio('Video', true), /updated native app/);
await assert.rejects(load({ setAudioRoute: async () => { throw new Error('denied'); } }).setAudioRoute('speaker'), /denied/);
const { registerPackage } = require('../plugins/withCallAudio');
const app = 'PackageList(this).packages.apply {\n}';
assert.equal(registerPackage(registerPackage(app)), registerPackage(app));
assert.match(registerPackage(app), /add\(CallAudioPackage\(\)\)/);
assert.throws(() => registerPackage('unknown template'), /could not be found/);
console.log('Call audio: real output state, speaker/phone defaults, failure reporting, cleanup and native registration passed.');
