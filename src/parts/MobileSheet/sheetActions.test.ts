import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { visibleSections } from '../../content';
import { router } from '../../routing';
import { layoutStore } from '../../state/layoutStore';
import { sheetActions, sheetNow } from './sheetActions';

/**
 * A stand-in for the browser: a history that can go back and forward, an
 * address, and a screen width. Enough for the router and the sheet to run
 * as they do on a phone.
 */
interface Entry {
  state: unknown;
  url: string;
}

const browser = (() => {
  let entries: Entry[] = [{ state: null, url: '/' }];
  let index = 0;
  let width = 390;
  const listeners = new Set<() => void>();
  const part = (name: 'pathname' | 'search' | 'hash'): string => new URL(entries[index]?.url ?? '/', 'http://site.test')[name];
  const go = (step: number): void => {
    // Like a real browser: the move happens a moment later, and nothing happens at either end.
    setTimeout(() => {
      if (index + step < 0 || index + step >= entries.length) return;
      index += step;
      for (const listener of [...listeners]) listener();
    }, 0);
  };
  const window = {
    history: {
      get state(): unknown {
        return entries[index]?.state ?? null;
      },
      pushState(state: unknown, _title: string, url?: string): void {
        entries = [...entries.slice(0, index + 1), { state, url: url ?? entries[index]?.url ?? '/' }];
        index++;
      },
      replaceState(state: unknown, _title: string, url?: string): void {
        entries[index] = { state, url: url ?? entries[index]?.url ?? '/' };
      },
      back: () => go(-1),
      forward: () => go(1),
    },
    location: {
      origin: 'http://site.test',
      get pathname(): string {
        return part('pathname');
      },
      get search(): string {
        return part('search');
      },
      get hash(): string {
        return part('hash');
      },
    },
    matchMedia: () => ({ matches: width >= 1100, addEventListener: () => undefined, removeEventListener: () => undefined }),
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'popstate') listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  return {
    window,
    reset(at = '/', state: unknown = null, screen = 390): void {
      entries = [{ state, url: at }];
      index = 0;
      width = screen;
    },
    steps: (): number => entries.length,
    at: (): number => index,
    url: (): string => entries[index]?.url ?? '',
    state: (): unknown => entries[index]?.state ?? null,
  };
})();

/** Let a Back or Forward of the stand-in browser happen. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

const aSection = visibleSections().find((section) => section.id !== 'home');
let stop: () => void = () => undefined;

beforeAll(() => {
  vi.stubGlobal('window', browser.window);
  router.start();
});

beforeEach(() => {
  browser.reset();
  router.reset();
  layoutStore.reset();
  stop = sheetActions.followHistory();
});

afterEach(() => {
  stop();
});

describe('the sheet and the Back button', () => {
  it('"Get started" adds one step at the same address; Close takes it back', async () => {
    sheetActions.open();
    expect(sheetNow()).toEqual({ open: true, tab: 'menu' });
    expect(browser.steps()).toBe(2);
    expect(browser.url()).toBe('/');
    expect(browser.state()).toEqual({ sheet: true });

    sheetActions.close();
    expect(sheetNow().open).toBe(false);
    await settled();
    expect(browser.at()).toBe(0);
    expect(browser.url()).toBe('/');
  });

  it('opening twice adds one step, not two', () => {
    sheetActions.open();
    sheetActions.open('content');
    expect(browser.steps()).toBe(2);
    expect(sheetNow()).toEqual({ open: true, tab: 'content' });
  });

  it('Back puts the sheet away and stays on the page; Forward brings it up again', async () => {
    sheetActions.open();
    browser.window.history.back();
    await settled();
    expect(sheetNow().open).toBe(false);
    expect(browser.url()).toBe('/');

    browser.window.history.forward();
    await settled();
    expect(sheetNow().open).toBe(true);
  });

  it('a page opened from the sheet: Back returns to the sheet on the start page, Back again closes it', async () => {
    expect(aSection).toBeDefined();
    if (!aSection) return;
    sheetActions.open();
    router.navigate({ path: aSection.path });
    expect(browser.steps()).toBe(3);

    router.back();
    await settled();
    expect(router.getLocation().route.kind).toBe('home');
    expect(sheetNow().open).toBe(true);

    browser.window.history.back();
    await settled();
    expect(sheetNow().open).toBe(false);
    expect(browser.at()).toBe(0);
  });

  it('closing on a page reached from the sheet leaves the history alone', async () => {
    if (!aSection) return;
    sheetActions.open();
    router.navigate({ path: aSection.path });
    const before = browser.at();
    sheetActions.close();
    await settled();
    expect(browser.at()).toBe(before);
    expect(sheetNow().open).toBe(false);
    expect(router.getLocation().route.path).toBe(aSection.path);
  });

  it('closing remembers which half was showing', async () => {
    if (!aSection) return;
    // A direct link: the sheet is up on the content without the visitor having chosen.
    browser.reset(`${aSection.path}/`);
    router.navigate({ path: aSection.path });
    layoutStore.reset();
    expect(sheetNow()).toEqual({ open: true, tab: 'content' });
    sheetActions.close();
    expect(sheetNow()).toEqual({ open: false, tab: 'content' });
    sheetActions.open();
    expect(sheetNow()).toEqual({ open: true, tab: 'content' });
  });

  it('opening again while the step back is still under way keeps the sheet up and gives it its step', async () => {
    sheetActions.open();
    sheetActions.close();
    sheetActions.open();
    await settled();
    expect(sheetNow().open).toBe(true);
    expect(browser.state()).toEqual({ sheet: true });
    browser.window.history.back();
    await settled();
    expect(sheetNow().open).toBe(false);
  });

  it('keeps the step counter the router stores in the history', () => {
    if (!aSection) return;
    router.navigate({ path: aSection.path });
    expect(browser.state()).toEqual({ depth: 1 });
    sheetActions.close();
    sheetActions.open();
    expect(browser.state()).toEqual({ depth: 1, sheet: true });
  });

  it('a reload on the step where the sheet was up shows it again', () => {
    stop();
    browser.reset('/', { depth: 0, sheet: true });
    layoutStore.reset();
    stop = sheetActions.followHistory();
    expect(sheetNow().open).toBe(true);
  });

  it('does nothing to the history on a wide screen', () => {
    stop();
    browser.reset('/', null, 1440);
    stop = sheetActions.followHistory();
    sheetActions.open();
    expect(browser.steps()).toBe(1);
    sheetActions.close();
    expect(browser.steps()).toBe(1);
  });
});
