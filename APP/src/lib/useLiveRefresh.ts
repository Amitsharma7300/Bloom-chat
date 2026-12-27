import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { connectRealtime } from './api';

// Screen reads are coalesced, serialized and rerun after a change during a request.
export function useLiveRefresh(refresh: () => Promise<unknown>, kinds: readonly string[] = [], enabled = true) {
  const latest = useRef({ refresh, kinds });
  latest.current = { refresh, kinds };
  useEffect(() => {
    if (!enabled) return;
    let disposed = false, running = false, dirty = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      if (disposed) return;
      if (running) { dirty = true; return; }
      running = true;
      try { await latest.current.refresh(); } catch { /* Preserve current data until retry. */ }
      finally { running = false; if (dirty && !disposed) { dirty = false; schedule(); } }
    };
    const schedule = () => {
      if (disposed || timer) return;
      timer = setTimeout(() => { timer = undefined; void run(); }, 180);
    };
    const stop = connectRealtime(event => {
      if (['connected', 'app.active', 'directory.changed', 'user.deleted', 'data.changed', 'conversation.expired', 'match.ended'].includes(event.type) || latest.current.kinds.includes(event.type)) schedule();
    });
    const safety = setInterval(() => { if (AppState.currentState === 'active') schedule(); }, 30_000);
    return () => { disposed = true; stop(); clearInterval(safety); if (timer) clearTimeout(timer); };
  }, [enabled]);
}
