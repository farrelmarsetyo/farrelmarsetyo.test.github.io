/**
 * router.ts: where the visitor is, and how to go somewhere else without
 * reloading the page (so the protein keeps running).
 * Farrel: you do not need to open this folder.
 *
 *   router.navigate({ path: item.path })        go to an item (adds a step to the browser's Back button)
 *   router.navigate({ view: '1UBQ' })           same page, open the molecule viewer on that PDB entry
 *   router.navigate({ view: '' })               same page, open the molecule viewer with nothing in it yet
 *   router.navigate({ view: null })             same page, back to Fold mode
 *   router.back('/igem')                        one step back; if the visitor arrived here directly, go to /igem instead
 *   useLocation()                               in React: the current SiteLocation (see RouterProvider.tsx)
 *
 * Nothing here touches the browser until start() is called (src/main.tsx does
 * that), so the file can be loaded while pages are prerendered.
 */
import { site } from '../content';
import { cleanPath, createRoutes } from './routes';
import type { LinkTarget, SiteLocation } from './routes';

/** The site's own route table: built from my-site/ and the base path the site is served under. */
export const routes = createRoutes(site, import.meta.env.BASE_URL);

export interface NavigateTarget {
  /** Content form ("/igem/igem-2025"). Left out: stay on the page that is open. */
  path?: string;
  /** A PDB id opens the molecule viewer on that entry, '' opens it empty, null closes it. Left out: keep what it is now. */
  view?: string | null;
  /** A heading on the page. Left out: none. */
  hash?: string;
}

export interface NavigateOptions {
  /** Replace the current step of the browser's history instead of adding one. */
  replace?: boolean;
}

/** How the current location was reached. The shell uses it to decide where keyboard focus goes. */
export type NavigationKind = 'load' | 'push' | 'replace' | 'pop';

type Listener = () => void;

const HOME: SiteLocation = { route: { kind: 'home', path: '/' }, view: null, hash: '' };

let current: SiteLocation = HOME;
let currentHref = '';
let lastKind: NavigationKind = 'load';
/** Counts navigations, so the shell can tell two visits to the same page apart. */
let sequence = 0;
/** How many steps of this visit lie behind the current one (kept in history.state, so it survives a reload). */
let depth = 0;
let started = false;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function readDepth(): number {
  const state: unknown = window.history.state;
  if (typeof state === 'object' && state !== null && 'depth' in state) {
    const value = (state as { depth: unknown }).depth;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return 0;
}

function readBrowser(kind: NavigationKind): void {
  const { pathname, search, hash } = window.location;
  const href = `${pathname}${search}${hash}`;
  depth = readDepth();
  if (href === currentHref && kind !== 'load') return;
  current = routes.parse(pathname, search, hash);
  currentHref = href;
  lastKind = kind;
  // Arriving on the site is not a navigation: focus stays where the browser put it.
  if (kind !== 'load') sequence++;
  emit();
}

function targetFor(target: NavigateTarget): LinkTarget {
  const path = target.path === undefined ? current.route.path : cleanPath(target.path);
  return {
    path,
    view: target.view === undefined ? current.view : target.view,
    hash: target.hash ?? '',
  };
}

export const router = {
  /** Begin following the browser's address. Called once, in the browser, before the first render. */
  start(): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    readBrowser('load');
    // "/igem" and "/igem/index.html" are the same page as "/igem/". Write the
    // address the way the site's own links write it, so that a press on the
    // link to the page that is open is recognised as "already here" and adds
    // no step to the Back button. (An address that leads nowhere is left as typed.)
    if (current.route.kind !== 'not-found') {
      const canonical = routes.hrefFor({ path: current.route.path, view: current.view, hash: current.hash });
      if (canonical !== currentHref) {
        window.history.replaceState(window.history.state, '', canonical);
        const { pathname, search, hash } = window.location;
        currentHref = `${pathname}${search}${hash}`;
      }
    }
    window.addEventListener('popstate', () => readBrowser('pop'));
  },

  /** The current location. Before start() (and on the server) this is the start page. */
  getLocation(): SiteLocation {
    return current;
  },

  /** How the current location was reached, and a number that goes up with every navigation. */
  getNavigation(): { kind: NavigationKind; sequence: number } {
    return { kind: lastKind, sequence };
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** The address a link to this target should carry (keeps the molecule viewer open when it is). */
  hrefFor(target: NavigateTarget): string {
    return routes.hrefFor(targetFor(target));
  },

  navigate(target: NavigateTarget, options: NavigateOptions = {}): void {
    if (typeof window === 'undefined') return;
    const href = routes.hrefFor(targetFor(target));
    const same = href === currentHref;
    if (!same) {
      // Asking for the page that is already open adds no step to the Back button.
      if (options.replace) window.history.replaceState({ depth }, '', href);
      else window.history.pushState({ depth: depth + 1 }, '', href);
    }
    const { pathname, search, hash } = window.location;
    depth = readDepth();
    current = same ? current : routes.parse(pathname, search, hash);
    currentHref = `${pathname}${search}${hash}`;
    lastKind = options.replace ? 'replace' : 'push';
    // Also when nothing changed: the visitor asked for this page, so focus moves to it.
    sequence++;
    emit();
  },

  /**
   * One step back. When the visitor opened this address directly (nothing of
   * this site lies behind it), go to `fallbackPath` instead of leaving the site.
   */
  back(fallbackPath = '/'): void {
    if (typeof window === 'undefined') return;
    if (depth > 0) window.history.back();
    else router.navigate({ path: fallbackPath }, { replace: true });
  },

  /** Tests only: forget everything. */
  reset(): void {
    current = HOME;
    currentHref = '';
    lastKind = 'load';
    sequence = 0;
    depth = 0;
    started = false;
  },
};
