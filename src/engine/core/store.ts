// A minimal observable state container: modules keep their settings here and the UI subscribes to it
// (useSyncExternalStore in React). The engine must not depend on UI libraries, so this replaces zustand inside src/engine.
export class Store<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private state: T) {}
  get(): T {
    return this.state;
  }
  set(patch: Partial<T>) {
    let changed = false;
    for (const k in patch) if (this.state[k] !== patch[k]) changed = true;
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const f of this.listeners) f();
  }
  subscribe = (f: () => void): (() => void) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };
  getSnapshot = (): T => this.state;
}
