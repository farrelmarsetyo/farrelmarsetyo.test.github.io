/**
 * breakpoint: is the window wide enough for the three columns?
 * From 1100 pixels the site is "desktop": menu, protein and content side by
 * side. Below that it is "phone": the protein fills the screen, with a bar at
 * the bottom and a sheet that slides up.
 *
 * The look is switched by CSS alone, with
 *     @media (width < 1100px) { … }        phone
 *     @media (width >= 1100px) { … }       desktop
 * so the page is right before any JavaScript runs. Use this hook only when a
 * part must BEHAVE differently (trap focus in the sheet, mount one of two
 * variants). Never use it to choose which of two layouts to render: on the
 * server and in the first render it answers 'unknown'.
 */
import { useSyncExternalStore } from 'react';

/** The same number is written in the CSS media queries. */
export const DESKTOP_MIN_WIDTH = 1100;
export const DESKTOP_QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;

export type Breakpoint = 'unknown' | 'phone' | 'desktop';

function subscribe(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** For code outside React (the command palette's actions, keyboard shortcuts). */
export function currentBreakpoint(): Breakpoint {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'unknown';
  return window.matchMedia(DESKTOP_QUERY).matches ? 'desktop' : 'phone';
}

export function useBreakpoint(): Breakpoint {
  return useSyncExternalStore(subscribe, currentBreakpoint, () => 'unknown');
}
