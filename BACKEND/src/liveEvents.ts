import { EventEmitter } from 'node:events';

export const liveEvents = new EventEmitter();
const pending = new Set<string>();
// Coalesce synchronous writes; deliver invalidations after their transaction commits.
export function scheduleUserRefresh(userId: string) {
  if (pending.has(userId)) return;
  pending.add(userId);
  queueMicrotask(() => { pending.delete(userId); liveEvents.emit('user.changed', userId); });
}
