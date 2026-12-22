// RouterProvider: tells every part below it which address is open.
// It shows nothing itself. In the browser the address comes from router.ts;
// while pages are prerendered (and in the very first render in the browser)
// it comes from `initialPath`, so both produce the same page.
// Safe to change: nothing here changes how the site looks.
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { JSX, ReactNode } from 'react';
import { router, routes } from './router';
import type { NavigationKind } from './router';
import type { Route, SiteLocation } from './routes';

const InitialLocation = createContext<SiteLocation | null>(null);

export interface RouterProviderProps {
  /**
   * The address to show first, without the site's base path: "/", "/igem/",
   * "/igem/igem-2025/". It may carry ?view=1UBQ and #heading.
   */
  initialPath?: string;
  children: ReactNode;
}

export function RouterProvider({ initialPath = '/', children }: RouterProviderProps): JSX.Element {
  const initial = useMemo(() => routes.parseSitePath(initialPath), [initialPath]);
  return <InitialLocation.Provider value={initial}>{children}</InitialLocation.Provider>;
}

/** The current location: { route, view, hash }. The part re-renders when the address changes. */
export function useLocation(): SiteLocation {
  const initial = useContext(InitialLocation);
  return useSyncExternalStore(router.subscribe, router.getLocation, () => initial ?? router.getLocation());
}

/** What the content column shows: { kind: 'home' | 'section' | 'item' | 'page' | 'not-found', path, ... }. */
export function useRoute(): Route {
  return useLocation().route;
}

const SERVER_NAVIGATION = 0;

/** A number that goes up with every navigation (0 until the first one), and how the last one happened. */
export function useNavigation(): { sequence: number; kind: NavigationKind } {
  const sequence = useSyncExternalStore(
    router.subscribe,
    () => router.getNavigation().sequence,
    () => SERVER_NAVIGATION,
  );
  return { sequence, kind: router.getNavigation().kind };
}
