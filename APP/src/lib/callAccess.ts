// Always use the conversation clock, never the duration of the current call.
export function callAccess(startedAtMs: number, premium: boolean, paid?: 'Voice' | 'Video' | null, now = Date.now()) {
  const elapsedSeconds = Number.isFinite(startedAtMs) ? Math.max(0, Math.floor((now - startedAtMs) / 1000)) : 0;
  const audioRemaining = premium || paid === 'Voice' || paid === 'Video' ? 0 : Math.max(0, 60 - elapsedSeconds);
  const videoRemaining = premium || paid === 'Video' ? 0 : Math.max(0, 120 - elapsedSeconds);
  return { elapsedSeconds, audioRemaining, videoRemaining, audioUnlocked: audioRemaining === 0, videoUnlocked: videoRemaining === 0 };
}
