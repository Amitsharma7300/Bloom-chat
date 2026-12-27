import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../src/lib/permissionSession.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { PermissionSession } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const granted = { granted: true, blocked: false, supported: true };
const denied = { granted: false, blocked: false, supported: true };
const blocked = { granted: false, blocked: true, supported: true };
const unsupported = { granted: false, blocked: false, supported: false };
let requests = [];
let states = { location: granted, notifications: granted };
const adapter = async (kind, request) => { if (request) requests.push(kind); return states[kind]; };
let session = new PermissionSession(adapter);
assert.equal(await session.next(), null);
await session.request('location'); await session.request('notifications');
assert.deepEqual(requests, [], 'Granted permissions must never prompt');
states = { location: denied, notifications: denied };
session = new PermissionSession(adapter);
assert.equal((await session.next()).kind, 'location');
await Promise.all([session.request('location'), session.request('location')]);
await session.request('location');
assert.deepEqual(requests, ['location'], 'Double tap or repeated request must not duplicate the OS dialog');
session.handled.add('location');
assert.equal((await session.next()).kind, 'notifications');
await session.request('notifications'); session.handled.add('notifications');
assert.equal(await session.next(), null);
assert.deepEqual(requests, ['location', 'notifications']);
// A later launch must remind again after denial or revocation.
session = new PermissionSession(adapter);
assert.equal((await session.next()).kind, 'location');
states = { location: blocked, notifications: unsupported };
requests = [];
session = new PermissionSession(adapter);
assert.equal((await session.next()).state.blocked, true);
await session.request('location'); session.handled.add('location');
assert.equal((await session.next()).state.supported, false);
await session.request('notifications');
assert.deepEqual(requests, [], 'Blocked and unsupported environments must not request permission');
// Returning from Settings can finish without a new OS prompt.
states = { location: granted, notifications: granted };
session = new PermissionSession(adapter);
assert.equal(await session.next(), null);
console.log('Permissions: sequence, granted, denied, revoked, blocked, unsupported, returning from Settings, and duplicate requests passed.');

// Dashboard entry requests native location once, before notification onboarding.
requests = [];
states = { location: denied, notifications: denied };
session = new PermissionSession(async (kind, request) => {
  if (request) { requests.push(kind); states[kind] = granted; }
  return states[kind];
});
assert.equal((await session.next({ requestLocation: true })).kind, 'notifications');
assert.deepEqual(requests, ['location']);
assert.equal(session.hasRequested('location'), true);
await session.next({ requestLocation: true });
assert.deepEqual(requests, ['location'], 'Dashboard rerenders must not duplicate the native request');

requests = [];
states = { location: denied, notifications: denied };
session = new PermissionSession(adapter);
assert.equal((await session.next({ requestLocation: true })).kind, 'location');
await session.next({ requestLocation: true });
assert.deepEqual(requests, ['location'], 'Denied auto requests must not prompt again in the same launch');

for (const state of [granted, blocked, unsupported]) {
  requests = [];
  states = { location: state, notifications: denied };
  session = new PermissionSession(adapter);
  await session.next({ requestLocation: true });
  assert.deepEqual(requests, [], 'Granted, blocked, and unsupported location must not auto prompt');
}
console.log('Dashboard location: automatic request, grant, denial, blocked access, and duplicate prevention passed.');

// Each new identity must acquire location even when the OS grant survives account deletion.
let savedLocations = 0;
requests = [];
states = { location: granted, notifications: granted };
session = new PermissionSession(adapter, async kind => { if (kind === 'location') savedLocations++; });
await session.next({ requestLocation: true });
await session.next({ requestLocation: true });
assert.equal(savedLocations, 1);
session = new PermissionSession(adapter, async kind => { if (kind === 'location') savedLocations++; });
await session.next({ requestLocation: true });
assert.equal(savedLocations, 2, 'Fresh identity must save its own location with an existing OS grant');
assert.deepEqual(requests, [], 'Existing OS grants must not trigger another native dialog');
console.log('Fresh account: existing location grant saves GPS again without duplicate native prompts.');
