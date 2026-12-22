/**
 * The only things this site remembers in the visitor's browser (localStorage):
 * the theme they chose, the width they dragged the content column to, and
 * their best "Fold it yourself" times (read and written by proteinStore).
 * Nothing else may be stored. No cookies, no tracking.
 *
 * The names are also used by the small script in the page's <head>
 * (tools/content/head.ts) that applies theme and width before the first paint.
 */
export const STORAGE_KEYS = {
  theme: 'site.theme',
  contentWidth: 'site.contentWidth',
  challengeBest: 'protein.challenge.best.v1',
} as const;

/** The narrowest and widest the content column can be dragged, in pixels (the same limits as "content-width" in settings.yml). */
export const CONTENT_WIDTH_MIN = 280;
export const CONTENT_WIDTH_MAX = 600;

/** localStorage if it exists and may be used (not while prerendering, not when the browser blocks it). */
export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStored(key: string): string | null {
  try {
    return browserStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** value = null forgets the entry. A full or blocked storage is ignored: the choice still holds for this visit. */
export function writeStored(key: string, value: string | null): void {
  try {
    const storage = browserStorage();
    if (!storage) return;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Nothing to do.
  }
}
