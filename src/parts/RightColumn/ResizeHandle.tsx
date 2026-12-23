// ResizeHandle: the inner edge of the content column (the side that faces the
// protein). Drag it to make the column wider or narrower; double-click it to
// go back to the width from my-site/settings.yml (content-width). With the
// keyboard: Left and Right move it (Shift for bigger steps), Home makes the
// column as narrow as it goes, End as wide as it goes, Enter resets it. The
// width is remembered in the visitor's browser.
// Safe to change: the look in RightColumn.css (.resize-handle). The limits
// and the size of a key step are in resize.ts.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { JSX, KeyboardEvent, PointerEvent } from 'react';
import { settings, wording } from '../../content';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { draggedWidth, shownWidth, widthForKey, widthLimits } from './resize';

function subscribeToWindowWidth(listener: () => void): () => void {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

/** The window's width in pixels; null on the server and in the first render, so both write the same page. */
function useWindowWidth(): number | null {
  return useSyncExternalStore(
    subscribeToWindowWidth,
    () => window.innerWidth,
    () => null,
  );
}

interface Drag {
  pointerId: number;
  startX: number;
  startWidth: number;
  /** What the visitor had chosen before this drag (null = the width from settings.yml), to go back to on Escape. */
  chosenBefore: number | null;
  /** The newest width asked for, waiting for the next frame. */
  pending: number | null;
  frame: number;
  moved: boolean;
}

export function ResizeHandle(): JSX.Element {
  const chosen = useStore(layoutStore, (s) => s.contentWidth) ?? settings.layout.contentWidth;
  const windowWidth = useWindowWidth();
  const limits = widthLimits(windowWidth, settings.layout.menuWidth);
  // What is really on screen: a width chosen in a wide window is held back in a narrow one.
  const width = shownWidth(chosen, windowWidth, settings.layout.menuWidth);
  // With the menu on the left the content column is on the right, so its inner edge is its left one.
  const side = settings.layout.menuSide === 'left' ? 'left' : 'right';
  const drag = useRef<Drag | null>(null);

  const stopDrag = useCallback((handle: HTMLElement | null, remember: boolean): void => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    cancelAnimationFrame(state.frame);
    handle?.removeAttribute('data-dragging');
    if (!state.moved) return;
    const final = state.pending ?? layoutCommands.contentWidth();
    if (remember) layoutCommands.setContentWidth(final);
    else if (state.chosenBefore === null) layoutCommands.resetContentWidth();
    else layoutCommands.setContentWidth(state.chosenBefore, false);
  }, []);

  // Leaving the page in the middle of a drag must not leave a frame waiting.
  useEffect(() => () => stopDrag(null, false), [stopDrag]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const handle = event.currentTarget;
    const column = handle.closest<HTMLElement>('.shell__content') ?? handle.parentElement;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: column?.getBoundingClientRect().width ?? width,
      chosenBefore: layoutStore.getState().contentWidth,
      pending: null,
      frame: 0,
      moved: false,
    };
    handle.setPointerCapture(event.pointerId);
    // No text gets selected while dragging.
    event.preventDefault();
    handle.focus({ preventScroll: true });
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId) return;
    const next = draggedWidth(state.startWidth, event.clientX - state.startX, side, limits);
    if (!state.moved && Math.abs(event.clientX - state.startX) < 2) return;
    if (!state.moved) event.currentTarget.setAttribute('data-dragging', 'true');
    state.moved = true;
    state.pending = next;
    // At most one change per frame: the protein's picture is resized with the column.
    cancelAnimationFrame(state.frame);
    state.frame = requestAnimationFrame(() => {
      if (drag.current === state && state.pending !== null) layoutCommands.setContentWidth(state.pending, false);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && drag.current) {
      stopDrag(event.currentTarget, false);
      event.preventDefault();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const result = widthForKey(event.key, event.shiftKey, width, side, limits);
    if (result === null) return;
    event.preventDefault();
    if (result.kind === 'reset') layoutCommands.resetContentWidth();
    else layoutCommands.setContentWidth(result.width);
  };

  return (
    <div
      className="resize-handle"
      data-side={side}
      role="separator"
      aria-orientation="vertical"
      aria-label={wording.content.resize}
      title={wording.content.resizeHint}
      aria-valuemin={limits.min}
      aria-valuemax={Math.max(limits.max, width)}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => {
        const dragged = drag.current !== null;
        stopDrag(event.currentTarget, true);
        // The pointer took hold of the edge and has let go: the edge gives the keyboard back, so that it does
        // not keep the thick bar that marks keyboard focus. (Tab still reaches it for the arrow keys.)
        if (dragged) event.currentTarget.blur();
      }}
      onPointerCancel={(event) => stopDrag(event.currentTarget, false)}
      onLostPointerCapture={(event) => stopDrag(event.currentTarget, true)}
      onDoubleClick={layoutCommands.resetContentWidth}
      onKeyDown={onKeyDown}
    />
  );
}
