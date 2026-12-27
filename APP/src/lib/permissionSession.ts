export type PermissionKind = 'location' | 'notifications';
export type PermissionState = { granted: boolean; blocked: boolean; supported: boolean };
export type PermissionAdapter = (kind: PermissionKind, request?: boolean) => Promise<PermissionState>;

// Each instance belongs to one launch. Dismissals never persist as permission grants.
export class PermissionSession {
  readonly handled = new Set<PermissionKind>();
  private readonly requested = new Set<PermissionKind>();
  private readonly pending = new Map<PermissionKind, Promise<PermissionState>>();
  constructor(private readonly adapter: PermissionAdapter, private readonly onGranted?: (kind: PermissionKind) => Promise<void> | void) {}
  hasRequested(kind: PermissionKind): boolean { return this.requested.has(kind); }
  async next({ requestLocation = false } = {}): Promise<{ kind: PermissionKind; state: PermissionState } | null> {
    for (const kind of ['location', 'notifications'] as const) {
      if (this.handled.has(kind)) continue;
      let state: PermissionState;
      try { state = kind === 'location' && requestLocation ? await this.request(kind) : await this.adapter(kind); }
      catch { state = { granted: false, blocked: false, supported: false }; }
      if (state.granted) { this.handled.add(kind); await this.onGranted?.(kind); continue; }
      return { kind, state };
    }
    return null;
  }
  request(kind: PermissionKind): Promise<PermissionState> {
    const pending = this.pending.get(kind);
    if (pending) return pending;
    const operation = (async () => {
      const current = await this.adapter(kind);
      if (current.granted || current.blocked || !current.supported || this.requested.has(kind)) return current;
      this.requested.add(kind);
      return this.adapter(kind, true);
    })();
    this.pending.set(kind, operation);
    void operation.then(() => this.pending.delete(kind), () => this.pending.delete(kind));
    return operation;
  }
}
