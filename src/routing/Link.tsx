// Link: a link to another place on this site. Clicking it changes the address
// and the content column without reloading the page, so the protein keeps
// running. Opening it in a new tab (Ctrl/Cmd/middle click) works as usual.
// Give it an address of another website, an email address or a file instead,
// and it is an ordinary link.
//
//   <Link to={item.path}>…</Link>            an item, a section ("/igem") or a page ("/about")
//   <Link to="/about" hash="education">      a heading on a page
//   <Link to={route.path} view="1UBQ">       the same page with the molecule viewer open
//
// The link that points at the page that is open gets aria-current="page":
// style the active state with  a[aria-current='page'] { … }.
// Safe to change: nothing here has a look of its own; pass className.
import type { AnchorHTMLAttributes, JSX, MouseEvent } from 'react';
import { useLocation } from './RouterProvider';
import { router, routes } from './router';
import { cleanPath } from './routes';

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** A place on this site in content form (item.path, section.path, "/"), or a full address (https://…, mailto:…). */
  to: string;
  /** A heading on the page, without "#". */
  hash?: string;
  /** A PDB id opens the molecule viewer, null closes it. Left out: the viewer stays as it is. */
  view?: string | null;
}

/** Is this an address of this site in content form? */
export function isSitePath(to: string): boolean {
  return to.startsWith('/') && !to.startsWith('//');
}

/**
 * A plain press of the main button with no key held: the kind this site handles
 * itself. Anything else (Ctrl, Cmd, Shift, Alt, the middle button) is left to
 * the browser, which opens a new tab or window as usual.
 */
export function isPlainPress(event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function plainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return isPlainPress(event) && !event.defaultPrevented;
}

export function Link({ to, hash, view, onClick, target, children, ...rest }: LinkProps): JSX.Element {
  const location = useLocation();
  if (!isSitePath(to)) {
    return (
      <a {...rest} href={to} target={target} onClick={onClick}>
        {children}
      </a>
    );
  }
  const path = cleanPath(to);
  const nextView = view === undefined ? location.view : view;
  const href = routes.hrefFor({ path, view: nextView, hash });
  const isCurrent = location.route.path === path && !hash && nextView === location.view;
  return (
    <a
      aria-current={isCurrent ? 'page' : undefined}
      {...rest}
      href={href}
      target={target}
      onClick={(event) => {
        onClick?.(event);
        // Let the browser do its own thing for new tabs, downloads and modified clicks.
        if (!plainClick(event) || (target !== undefined && target !== '_self') || rest.download !== undefined) return;
        event.preventDefault();
        router.navigate({ path, view: nextView, hash });
      }}
    >
      {children}
    </a>
  );
}
