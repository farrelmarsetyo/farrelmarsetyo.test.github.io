/**
 * themeStore: light or dark.
 * Farrel: the colours of both themes, and which one visitors see first, are in
 * my-site/settings.yml. You do not need to open this file.
 *
 * A visitor can choose "light", "dark" or "system" (same as their device).
 * The choice is remembered in their browser. What is shown is written on the
 * page as <html data-theme="light"> or "dark"; the colours follow from that
 * through the CSS variables (--bg, --text, --muted, --line, --accent), and the
 * protein re-reads them whenever the attribute changes.
 *
 *   themeCommands.choose('dark')
 *   useStore(themeStore, (s) => s.choice)     'system' | 'light' | 'dark'
 *   useStore(themeStore, (s) => s.shown)      'light' | 'dark'
 *
 * The small script in the page's <head> (tools/content/head.ts) has already
 * set the attribute before this code runs; start() only picks the state up.
 */
import { settings } from '../content';
import type { ThemeChoice } from '../content';
import { createStore } from './createStore';
import { STORAGE_KEYS, readStored, writeStored } from './storage';

export type ShownTheme = 'light' | 'dark';

export interface ThemeState {
  /** What the visitor chose, or the site's setting while they have not chosen. */
  choice: ThemeChoice;
  /** What is on screen. */
  shown: ShownTheme;
}

const DARK_DEVICE = '(prefers-color-scheme: dark)';

function isChoice(value: string | null): value is ThemeChoice {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Without a browser, "system" counts as light (the page's CSS still follows the device). */
function deviceTheme(): ShownTheme {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_DEVICE).matches ? 'dark' : 'light';
}

function resolve(choice: ThemeChoice): ShownTheme {
  return choice === 'system' ? deviceTheme() : choice;
}

export const themeStore = createStore<ThemeState>(() => ({
  choice: settings.theme,
  shown: settings.theme === 'dark' ? 'dark' : 'light',
}));

function apply(choice: ThemeChoice): void {
  const shown = resolve(choice);
  if (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') !== shown) {
    document.documentElement.setAttribute('data-theme', shown);
  }
  themeStore.setState({ choice, shown });
}

let started = false;

export const themeCommands = {
  /** Pick the state up from the browser and follow the device while the choice is "system". Called once by src/main.tsx. */
  start(): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    const stored = readStored(STORAGE_KEYS.theme);
    apply(isChoice(stored) ? stored : settings.theme);
    if (typeof window.matchMedia === 'function') {
      window.matchMedia(DARK_DEVICE).addEventListener('change', () => {
        if (themeStore.getState().choice === 'system') apply('system');
      });
    }
  },

  /** The visitor's choice. It is remembered for their next visit. */
  choose(choice: ThemeChoice): void {
    writeStored(STORAGE_KEYS.theme, choice);
    apply(choice);
  },

  /** Light <-> dark, starting from what is on screen. */
  toggle(): void {
    themeCommands.choose(themeStore.getState().shown === 'dark' ? 'light' : 'dark');
  },
};
