import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
async function sourceModule(file) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
const { callAccess } = await sourceModule('../src/lib/callAccess.ts');
const start = 100000;
assert.equal(callAccess(start, false, null, start + 59000).audioUnlocked, false);
assert.equal(callAccess(start, false, null, start + 60000).audioUnlocked, true);
for (const elapsed of [60000, 75000, 119000]) {
  const access = callAccess(start, false, null, start + elapsed);
  assert.equal(access.audioUnlocked, true);
  assert.equal(access.videoUnlocked, false);
  assert.equal(access.videoRemaining, 120 - Math.floor(elapsed / 1000));
}
assert.equal(callAccess(start, false, null, start + 120000).videoUnlocked, true);
assert.equal(callAccess(start, false, 'Voice', start).videoUnlocked, false);
assert.equal(callAccess(start, false, 'Video', start).videoUnlocked, true);
assert.equal(callAccess(start, true, null, start).videoUnlocked, true);
assert.equal(callAccess(NaN, false, null, start).videoUnlocked, false);
const { nextProfileReminder } = await sourceModule('../src/lib/profileReminderPolicy.ts');
assert.equal(nextProfileReminder(10, false, 0), 'age');
assert.equal(nextProfileReminder(10, false, 1), 'profile');
assert.equal(nextProfileReminder(10, false, 2), null);
assert.equal(nextProfileReminder(80, true, 0), 'profile');
assert.equal(nextProfileReminder(100, true, 0), null);
assert.equal(nextProfileReminder(10, false, 0), 'age', 'A new opening must remind again');
console.log('Call clock independence, paid/Premium rules, age reminders, completion suppression, and per-opening limits passed.');
