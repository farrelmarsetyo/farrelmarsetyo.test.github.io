/**
 * useScrollbarRoom: tells the CSS how much room a scrollbar takes beside a
 * box that scrolls. On Windows and Linux a scrollbar takes about 10px of the
 * box; on a Mac or a phone it lies over the text and takes none. The columns
 * use the number to keep their text at the same distance from both edges
 * everywhere, and to keep it from jumping when a page becomes long enough to
 * scroll (the box must have "scrollbar-gutter: stable" in its CSS).
 * Farrel: you do not need to open this file.
 */
import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

/**
 * Measures `box` and writes the scrollbar's width, in pixels, into the CSS
 * variable `variable` on `root` (so everything inside `root` can use it).
 */
export function useScrollbarRoom(box: RefObject<HTMLElement | null>, root: RefObject<HTMLElement | null>, variable: string): void {
  useLayoutEffect(() => {
    const scroller = box.current;
    const target = root.current;
    if (!scroller || !target) return undefined;
    const measure = (): void => {
      // Nothing to measure while the box is not on screen (a closed sheet on a phone).
      if (scroller.offsetWidth === 0) return;
      target.style.setProperty(variable, `${scroller.offsetWidth - scroller.clientWidth}px`);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [box, root, variable]);
}
