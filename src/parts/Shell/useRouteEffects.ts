/**
 * useRouteEffects: what has to happen around the page when the address
 * changes. Used once, by <RouteEffects /> in the Shell.
 *  - the browser tab gets the page's name;
 *  - the keyboard focus moves to the new page's heading and the content
 *    column scrolls back to its top (or to the heading named after "#");
 *    after the browser's Back button it returns to the card that was opened;
 *  - on a phone, the sheet comes up on the content;
 *  - the protein is told whether the address asks for the molecule viewer.
 */
import { useEffect, useRef } from 'react';
import { router, routes, useLocation, useNavigation } from '../../routing';
import { currentBreakpoint } from '../../state/breakpoint';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { proteinStore } from '../../state/proteinStore';
import { sheetActions, sheetNow } from '../MobileSheet/sheetActions';
import { ROUTE_FOCUS_ATTRIBUTE } from '../shared/RouteHeading';

/** The id of the content column's <main> (the "Skip to content" link points at it). */
export const CONTENT_ID = 'content';

/** Where focus goes after navigation: the heading the content marked (see shared/RouteHeading.tsx), else the column itself. */
export function focusContent(): void {
  const main = document.getElementById(CONTENT_ID);
  const target = main?.querySelector<HTMLElement>(`[${ROUTE_FOCUS_ATTRIBUTE}]`) ?? main;
  target?.focus({ preventScroll: true });
}

/**
 * "Skip to content": make sure the content can be seen, then put the keyboard
 * on it. With the side columns hidden they come back; on a phone the sheet
 * comes up on its content half.
 */
export function goToContent(): void {
  if (layoutStore.getState().sidebarsHidden) layoutCommands.setSidebarsHidden(false);
  if (currentBreakpoint() === 'phone') {
    if (sheetNow().open) sheetActions.show('content');
    else sheetActions.open('content');
  }
  // After the columns or the sheet have appeared: something that is not shown cannot take the focus.
  requestAnimationFrame(focusContent);
}

/**
 * After the browser's Back button on a list: the link that leads to the page
 * the visitor has just come back from (the card they had opened), so the
 * keyboard continues where it left the list. null when there is no such link.
 */
function linkTo(path: string): HTMLElement | null {
  const main = document.getElementById(CONTENT_ID);
  if (!main) return null;
  for (const link of main.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (link.target !== '' && link.target !== '_self') continue;
    if (link.origin === window.location.origin && routes.parse(link.pathname).route.path === path) return link;
  }
  return null;
}

function scrollContentToTop(): void {
  for (const scroller of document.querySelectorAll<HTMLElement>(`#${CONTENT_ID} [data-scroll-root]`)) scroller.scrollTop = 0;
}

export function useRouteEffects(): void {
  const location = useLocation();
  const { sequence } = useNavigation();
  const { route, view, hash } = location;

  useEffect(() => {
    document.title = routes.titleFor(location);
  }, [location]);

  // Milestone 4 shows the molecule viewer when mode is 'view'. Until then only the state is kept.
  useEffect(() => {
    proteinStore.setState({ mode: view === null ? 'fold' : 'view' });
  }, [view]);

  const previous = useRef({ path: route.path, view, sequence });
  useEffect(() => {
    const before = previous.current;
    previous.current = { path: route.path, view, sequence };
    const arrived = sequence === 0;
    // Only the viewer was opened or closed: the content did not change, so nothing moves.
    if (!arrived && before.path === route.path && before.view !== view) return undefined;
    const kind = router.getNavigation().kind;

    // Phones: something other than the start page was asked for, so bring it into view.
    // Only on a phone: on a wide screen there is no sheet, and a sheet marked as
    // "up" there would cover the protein as soon as the window is made narrow.
    if (!arrived && before.path !== route.path && route.kind !== 'home' && currentBreakpoint() === 'phone') {
      layoutStore.setState({ sheetOpen: true, sheetTab: 'content' });
    }

    // After the parts have drawn the new page (and the sheet has come up).
    const frame = requestAnimationFrame(() => {
      const heading = hash === '' ? null : document.getElementById(hash);
      if (heading) {
        heading.scrollIntoView({ block: 'start' });
        if (!arrived) {
          if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
          heading.focus({ preventScroll: true });
        }
        return;
      }
      if (arrived) return;
      // Back and Forward keep the place the content was scrolled to.
      if (kind !== 'pop') scrollContentToTop();
      // Back to a list: the keyboard returns to the card that was opened, not to the top of the list.
      const card = kind === 'pop' && (route.kind === 'home' || route.kind === 'section') && before.path !== route.path ? linkTo(before.path) : null;
      if (card) card.focus({ preventScroll: true });
      else focusContent();
    });
    return () => cancelAnimationFrame(frame);
  }, [route.path, route.kind, view, hash, sequence]);
}

/** Shows nothing. It is its own small part so that a change of address redraws only this, not the whole Shell. */
export function RouteEffects(): null {
  useRouteEffects();
  return null;
}
