/**
 * scrollMemory: how far down each page of the content column was scrolled, so
 * that the browser's Back button brings a list back where it was left.
 * No look, no labels. Farrel: you do not need to open this file.
 */

/** How the page was reached (the kinds of src/routing/router.ts). */
export type ArrivalKind = 'load' | 'push' | 'replace' | 'pop';

export interface ScrollMemory {
  /** The visitor scrolled: remember how far, for the page that is open. */
  record(path: string, top: number): void;
  /**
   * A page has been opened. Returns how far to scroll it, or null to leave
   * that to the page (which starts at its top).
   * Only Back and Forward bring a position back. Opening a page any other way
   * is a fresh visit: what was remembered for it is forgotten, so a later Back
   * to this visit finds its top and not the place of some earlier visit.
   */
  arrive(path: string, kind: ArrivalKind, hasHash: boolean): number | null;
}

export function createScrollMemory(): ScrollMemory {
  const scrolledTo = new Map<string, number>();
  return {
    record(path, top) {
      scrolledTo.set(path, top);
    },
    arrive(path, kind, hasHash) {
      if (kind === 'pop') return hasHash ? null : (scrolledTo.get(path) ?? 0);
      if (kind !== 'load') scrolledTo.delete(path);
      return null;
    },
  };
}
