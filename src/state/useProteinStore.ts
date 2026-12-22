/**
 * React access to proteinStore.
 *
 *   const percent = useProteinStore((s) => Math.round(s.q * 100));
 *
 * The component re-renders only when the selected value changes, so pick the
 * smallest thing you show (a rounded number, one flag), not the whole state.
 * A selector must return a number, string, boolean, null, or an object taken
 * straight from the state (s.challenge, s.hovered). Never build a new object
 * or array inside it: React would see a "change" on every call.
 */
import { useSyncExternalStore } from 'react';
import { proteinStore } from './proteinStore';
import type { ProteinState } from './proteinStore';

export function useProteinStore<T>(selector: (state: ProteinState) => T): T {
  return useSyncExternalStore(
    proteinStore.subscribe,
    () => selector(proteinStore.getState()),
    () => selector(proteinStore.getServerState()),
  );
}
