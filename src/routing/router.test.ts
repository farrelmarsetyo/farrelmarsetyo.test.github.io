import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { visibleSections } from '../content';
import { router, routes } from './router';

/** A browser's address bar and history, just enough of them for the router. */
interface FakeBrowser {
  steps: { href: string; state: unknown }[];
  at: number;
  href(): string;
}

function fakeBrowser(firstHref: string): FakeBrowser {
  const browser: FakeBrowser = {
    steps: [{ href: firstHref, state: null }],
    at: 0,
    href: () => browser.steps[browser.at]?.href ?? '',
  };
  const location = {
    get pathname(): string {
      return new URL(browser.href(), 'http://site.test').pathname;
    },
    get search(): string {
      return new URL(browser.href(), 'http://site.test').search;
    },
    get hash(): string {
      return new URL(browser.href(), 'http://site.test').hash;
    },
  };
  const history = {
    get state(): unknown {
      return browser.steps[browser.at]?.state ?? null;
    },
    pushState(state: unknown, _title: string, href: string): void {
      browser.steps = [...browser.steps.slice(0, browser.at + 1), { href, state }];
      browser.at++;
    },
    replaceState(state: unknown, _title: string, href: string): void {
      browser.steps[browser.at] = { href, state };
    },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location, history, addEventListener: () => undefined },
  });
  return browser;
}

const section = visibleSections().find((entry) => entry.id !== 'home' && entry.path !== '/');

describe('the router in a browser', () => {
  beforeEach(() => router.reset());
  afterEach(() => {
    router.reset();
    Reflect.deleteProperty(globalThis, 'window');
  });

  it('has a section of the real site to test with', () => {
    expect(section).toBeDefined();
  });

  it('writes an address without its last slash the way the site\'s own links write it, without adding a step', () => {
    if (!section) return;
    const withSlash = routes.hrefFor({ path: section.path });
    const typed = withSlash.replace(/\/$/, '');
    expect(typed).not.toBe(withSlash);
    const browser = fakeBrowser(typed);
    router.start();
    expect(browser.href()).toBe(withSlash);
    expect(browser.steps).toHaveLength(1);
    expect(router.getLocation().route.path).toBe(section.path);
    // Not a navigation: keyboard focus stays where the browser put it.
    expect(router.getNavigation()).toEqual({ kind: 'load', sequence: 0 });
  });

  it('adds no step to the Back button for a press on the link to the page that is open', () => {
    if (!section) return;
    const browser = fakeBrowser(routes.hrefFor({ path: section.path }).replace(/\/$/, ''));
    router.start();
    router.navigate({ path: section.path });
    expect(browser.steps).toHaveLength(1);
    // The visitor asked for the page all the same, so focus moves to it.
    expect(router.getNavigation().sequence).toBe(1);
  });

  it('does the same for "index.html" and keeps a heading in the address', () => {
    if (!section) return;
    const withSlash = routes.hrefFor({ path: section.path });
    const browser = fakeBrowser(`${withSlash}index.html#part`);
    router.start();
    expect(browser.href()).toBe(`${withSlash}#part`);
    expect(browser.steps).toHaveLength(1);
  });

  it('leaves an address that leads nowhere as it was typed', () => {
    const browser = fakeBrowser('/no-such-page');
    router.start();
    expect(browser.href()).toBe('/no-such-page');
    expect(router.getLocation().route.kind).toBe('not-found');
  });

  it('goes to another page with one new step, and to the fallback when there is nothing to go back to', () => {
    if (!section) return;
    const browser = fakeBrowser(routes.hrefFor({ path: '/' }));
    router.start();
    router.navigate({ path: section.path });
    expect(browser.steps).toHaveLength(2);
    expect(browser.href()).toBe(routes.hrefFor({ path: section.path }));
    router.reset();
    const direct = fakeBrowser(routes.hrefFor({ path: section.path }));
    router.start();
    router.back('/');
    expect(direct.steps).toHaveLength(1);
    expect(direct.href()).toBe(routes.hrefFor({ path: '/' }));
  });
});
