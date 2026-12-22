/**
 * createStore: the tiny shared-state helper behind themeStore and layoutStore
 * (proteinStore is the same idea, written out by hand).
 * Farrel: you do not need to open this folder.
 *
 *   const store = createStore({ open: false });
 *   store.getState().open        read
 *   store.setState({ open: true })   change; listeners run only if a value really changed
 *   useStore(store, (s) => s.open)   in React (see useStore.ts)
 *
 * Nothing here touches window or document, so every store can be loaded while
 * the pages are prerendered. getServerState() is what the server and the first
 * render in the browser see; it never changes.
 */
export type Listener = () => void;

export interface Store<T extends object> {
  getState(): T;
  /** The state before anything happened in the browser. */
  getServerState(): T;
  setState(patch: Partial<T>): void;
  /** Returns the function that unsubscribes. */
  subscribe(listener: Listener): () => void;
  /** Back to the starting state (tests). */
  reset(): void;
}

export function createStore<T extends object>(initial: () => T): Store<T> {
  const serverState = initial();
  let state = initial();
  const listeners = new Set<Listener>();
  const emit = (): void => {
    for (const listener of [...listeners]) listener();
  };
  return {
    getState: () => state,
    getServerState: () => serverState,
    setState(patch) {
      let next: T | null = null;
      for (const key of Object.keys(patch) as (keyof T)[]) {
        const value = patch[key];
        if (value === undefined || Object.is(state[key], value)) continue;
        next ??= { ...state };
        next[key] = value as T[keyof T];
      }
      if (!next) return;
      state = next;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset() {
      state = initial();
      emit();
    },
  };
}
