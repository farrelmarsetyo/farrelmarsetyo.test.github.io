// RightColumn: the content column. What it shows follows the address: the
// start page and the section lists show cards; an item or a page opens in
// place of the cards, with a Back link; an unknown address gets a short
// "page not found". Its inner edge can be dragged to change the width.
// Going back in the browser returns to the place the list was scrolled to.
// Safe to change: spacing and text sizes in RightColumn.css; how text from
// the Markdown files looks, in prose.css.
// Do not: put the protein's controls here. The Shell pins them under this part.
import { useLayoutEffect, useRef } from 'react';
import type { JSX, RefObject } from 'react';
import { itemBySlug } from '../../content';
import { useLocation, useNavigation } from '../../routing';
import { ContentBrowser } from '../ContentBrowser/ContentBrowser';
import { ItemDetail } from '../ItemDetail/ItemDetail';
import { NotFound } from '../NotFound/NotFound';
import { PageView } from '../PageView/PageView';
import '../shared/shared.css';
import { useScrollbarRoom } from '../shared/useScrollbarRoom';
import { ResizeHandle } from './ResizeHandle';
import { createScrollMemory } from './scrollMemory';
import './RightColumn.css';
import './prose.css';

/** How far each address was scrolled, for this visit only (nothing is stored in the browser). */
const memory = createScrollMemory();

/**
 * Remembers how far the column was scrolled at each address and, when the
 * visitor comes back with the browser's Back or Forward button, scrolls
 * there again. (Opening a page by a link starts at its top: the Shell does that.)
 */
function useScrollMemory(scroller: RefObject<HTMLDivElement | null>): () => void {
  const { route, hash } = useLocation();
  const { sequence, kind } = useNavigation();
  const path = useRef(route.path);
  useLayoutEffect(() => {
    path.current = route.path;
    // sequence 0: the page has just been opened, nothing to go back to.
    const top = memory.arrive(route.path, sequence === 0 ? 'load' : kind, hash !== '');
    const box = scroller.current;
    if (box && top !== null) box.scrollTop = top;
  }, [scroller, route.path, hash, sequence, kind]);
  return () => {
    if (scroller.current) memory.record(path.current, scroller.current.scrollTop);
  };
}

function Content(): JSX.Element {
  const { route } = useLocation();
  switch (route.kind) {
    case 'home':
      return <ContentBrowser section={null} />;
    case 'section':
      return <ContentBrowser section={route.section} />;
    case 'item': {
      const item = itemBySlug(route.slug);
      // key: a fresh part for every item, so nothing of the last one lingers.
      return item ? <ItemDetail key={item.slug} item={item} /> : <NotFound />;
    }
    case 'page':
      return <PageView key={route.page} page={route.page} />;
    default:
      return <NotFound />;
  }
}

export function RightColumn(): JSX.Element {
  const column = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const onScroll = useScrollMemory(scroller);
  // Where a scrollbar takes room (Windows, Linux), the text keeps its distance
  // from the column's edge and does not jump when a page is long enough to scroll.
  useScrollbarRoom(scroller, column, '--content-scrollbar');
  return (
    <div className="right-column" ref={column}>
      <ResizeHandle />
      {/* data-scroll-root: the Shell scrolls this back to the top after navigation. */}
      <div className="right-column__scroll ui-scroll" data-scroll-root="" ref={scroller} onScroll={onScroll}>
        <Content />
      </div>
    </div>
  );
}
