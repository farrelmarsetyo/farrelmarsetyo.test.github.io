/**
 * React access to a store made with createStore.
 *
 *   const hidden = useStore(layoutStore, (s) => s.sidebarsHidden);
 *
 * The part re-renders only when the selected value changes. A selector must
 * return a number, string, boolean, null, or an object taken straight from
 * the state. Never build a new object or array inside it.
 * On the server and during the first render in the browser the selector sees
 * the store's starting state, so the prerendered page and the live page agree.
 */
import { useSyncExternalStore } from 'react';
import type { Store } from './createStore';

export function useStore<T extends object, R>(store: Store<T>, selector: (state: T) => R): R {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getServerState()),
  );
}
