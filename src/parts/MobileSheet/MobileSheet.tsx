// MobileSheet: on a phone, the sheet that slides up over the protein with the
// menu and the content in it. "Get started" in the bottom bar opens it.
// It leaves the top of the protein in view. To put it away: the × button,
// Escape, a tap on the protein above it, pulling its top strip down, the
// Close button in the bottom bar, or the browser's Back button.
// On a narrow phone it shows one half at a time ("Menu" or "Content", the two
// words at its top); from 720px wide it shows both side by side.
// On a wide screen this part does nothing: its two children are simply the
// two side columns.
// Safe to change: the look and the sizes in MobileSheet.css. The words are in
// my-site/wording.yml (mobile).
// Do not: stop rendering {children}. The menu and the content are the same
// ones the wide layout shows; only CSS decides where they appear.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX, MouseEvent, ReactNode } from 'react';
import { wording } from '../../content';
import { isPlainPress, routes } from '../../routing';
import { useBreakpoint } from '../../state/breakpoint';
import { Glyph } from '../shared/Glyph';
import { focusableIn } from '../shared/focusable';
import '../shared/shared.css';
import './MobileSheet.css';
import { sheetActions } from './sheetActions';
import { opensContent } from './sheetLogic';
import { useSheet } from './useSheet';
import { useSheetDrag } from './useSheetDrag';

export interface MobileSheetProps {
  /** The menu column and the content column, as the Shell renders them (marked data-sheet-part="menu" / "content"). */
  children: ReactNode;
}

/** The sheet's id: the button in the bottom bar says which thing it opens. */
export const SHEET_ID = 'site-sheet';
/** The button in the bottom bar carries this attribute, so focus can return to it when the sheet closes. */
export const SHEET_TOGGLE_ATTRIBUTE = 'data-sheet-toggle';

export function MobileSheet({ children }: MobileSheetProps): JSX.Element {
  const { open, tab } = useSheet();
  const phone = useBreakpoint() === 'phone';
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  // Sliding is switched on a moment after the page has appeared, so a sheet
  // that is up from the start (a direct link to an item) is simply there.
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const stop = sheetActions.followHistory();
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setMotion(true));
    });
    return () => {
      stop();
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  // While the sheet is up, the protein behind it takes no presses and no keys
  // (a tap there closes the sheet instead, see the scrim below).
  useEffect(() => {
    const stage = root.current?.parentElement?.querySelector<HTMLElement>(':scope > .shell__stage');
    if (!stage || !phone || !open) return undefined;
    stage.setAttribute('inert', '');
    return () => stage.removeAttribute('inert');
  }, [phone, open]);

  // Keyboard focus goes into the sheet when it comes up and back to the
  // button in the bar when it goes away.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    const sheet = root.current;
    if (!phone || !sheet) return;
    const focused = document.activeElement;
    if (open) {
      if (!sheet.contains(focused)) (focusableIn(sheet)[0] ?? sheet).focus({ preventScroll: true });
    } else if (focused === null || focused === document.body || sheet.contains(focused)) {
      document.querySelector<HTMLElement>(`[${SHEET_TOGGLE_ATTRIBUTE}]`)?.focus({ preventScroll: true });
    }
  }, [open, phone]);

  // Escape puts the sheet away, wherever the keyboard is (unless a window that lies over the page has it).
  useEffect(() => {
    if (!phone || !open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
      sheetActions.close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [phone, open]);

  const close = useCallback(() => sheetActions.close(), []);
  useSheetDrag(head, root, phone && open, close);

  // A press on a menu row shows the page it leads to, also when that page is
  // already the open one (the address does not change then, so nothing else would happen).
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (!phone || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link || !link.closest('[data-sheet-part="menu"]')) return;
    const pressed = {
      modified: !isPlainPress(event),
      leavesThePage: (link.target !== '' && link.target !== '_self') || link.hasAttribute('download'),
      sameSite: link.origin === window.location.origin,
      knownPage: routes.parse(link.pathname, link.search, link.hash).route.kind !== 'not-found',
    };
    if (opensContent(pressed)) sheetActions.show('content');
  };

  return (
    <>
      {/* The part of the protein that still shows above the sheet: a tap there puts the sheet away. */}
      <div className="mobile-sheet__scrim" data-open={open} aria-hidden="true" onClick={close} />
      <div
        className="mobile-sheet"
        id={SHEET_ID}
        ref={root}
        data-open={open}
        data-tab={tab}
        data-motion={motion ? '' : undefined}
        // Only a phone has a sheet to name; on a wide screen this wrapper is invisible to everyone.
        role={phone ? 'dialog' : undefined}
        aria-label={phone ? wording.mobile.sheetLabel : undefined}
        tabIndex={phone ? -1 : undefined}
        inert={phone && !open}
        onClick={onClick}
      >
        <div className="mobile-sheet__head" ref={head}>
          <span className="mobile-sheet__handle" aria-hidden="true" />
          <div className="mobile-sheet__tabs" role="group" aria-label={wording.mobile.sheetParts}>
            <button className="mobile-sheet__tab" type="button" aria-pressed={tab === 'menu'} onClick={() => sheetActions.show('menu')}>
              {wording.mobile.openMenu}
            </button>
            <button className="mobile-sheet__tab" type="button" aria-pressed={tab === 'content'} onClick={() => sheetActions.show('content')}>
              {wording.content.label}
            </button>
          </div>
          <button className="mobile-sheet__close" type="button" aria-label={wording.mobile.close} onClick={close}>
            <Glyph name="close" />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
