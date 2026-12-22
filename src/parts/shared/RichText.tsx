// RichText: shows text that was written in a Markdown file in my-site/ (the
// body of an item, a page, the bio). The content loader has already turned it
// into safe HTML. Links to other pages of this site inside the text change
// the address without reloading, so the protein keeps running.
// Safe to change: the look, in shared.css (.rich-text).
import type { JSX, MouseEvent } from 'react';
import { isPlainPress, router, routes } from '../../routing';
import './shared.css';

export interface RichTextProps {
  /** HTML from the content loader (item.html, page.html, settings.bioHtml). Never text typed by a visitor. */
  html: string;
  className?: string;
  /** 'span' for text inside a line (the bio), 'div' for paragraphs. */
  as?: 'div' | 'span';
}

function onClick(event: MouseEvent<HTMLElement>): void {
  if (event.defaultPrevented || !isPlainPress(event)) return;
  const anchor = event.target instanceof Element ? event.target.closest('a') : null;
  if (!anchor || (anchor.target !== '' && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  const place = routes.parse(url.pathname, url.search, url.hash);
  // Files, pictures and unknown addresses are left to the browser.
  if (place.route.kind === 'not-found') return;
  event.preventDefault();
  // "/view/1UBQ/": a link to a structure. It opens the molecule viewer and leaves the page that is being read where it is.
  if (place.view !== null && !url.searchParams.has('view')) {
    router.navigate({ view: place.view });
    return;
  }
  router.navigate({ path: place.route.path, view: url.searchParams.has('view') ? place.view : undefined, hash: place.hash });
}

export function RichText({ html, className, as = 'div' }: RichTextProps): JSX.Element {
  const Tag = as;
  // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the links inside handle the keyboard themselves
  return <Tag className={className ? `rich-text ${className}` : 'rich-text'} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}
