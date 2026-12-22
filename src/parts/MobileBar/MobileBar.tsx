// MobileBar: on a phone, the bar at the bottom of the screen. It holds the
// controls of what the middle shows (the folding protein, or the molecule
// viewer in View mode), the name (a link to the start page, which on a phone is
// the protein) with one line about Farrel under it, and the "Get started"
// button that brings up the sheet with the menu and the content. While the
// sheet is up the button says "Close" and the protein's controls are out of
// the way.
// On a wide screen it is not shown.
// Safe to change: the look in MobileBar.css. The words are in
// my-site/wording.yml (mobile); the name and the line under it are "name" and
// "tagline" in my-site/settings.yml (without a tagline, "affiliation" is used).
import type { JSX, MouseEvent, ReactNode } from 'react';
import { settings, wording } from '../../content';
import { Link, isPlainPress, useRoute } from '../../routing';
import { useBreakpoint } from '../../state/breakpoint';
import { layoutStore } from '../../state/layoutStore';
import { SHEET_ID, SHEET_TOGGLE_ATTRIBUTE } from '../MobileSheet/MobileSheet';
import { sheetActions } from '../MobileSheet/sheetActions';
import { useSheet } from '../MobileSheet/useSheet';
import './MobileBar.css';

export interface MobileBarProps {
  /** The controls of what the middle shows, in their bar shape (the Shell passes <FoldControls variant="bar" />, or <ViewerControls variant="bar" /> in View mode). */
  children: ReactNode;
}

export function MobileBar({ children }: MobileBarProps): JSX.Element {
  const { open, tab } = useSheet();
  const phone = useBreakpoint() === 'phone';
  const onStartPage = useRoute().kind === 'home';
  const toggle = { [SHEET_TOGGLE_ATTRIBUTE]: '' };

  // The name leads to the start page, and on a phone the start page is the protein: the sheet goes away.
  const goHome = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!open || !isPlainPress(event)) return;
    if (onStartPage) {
      // Already there: nothing to load, only the sheet to put away.
      event.preventDefault();
      sheetActions.close();
    } else {
      layoutStore.setState({ sheetOpen: false, sheetTab: tab });
    }
  };

  // One line that says who this is: the first thing a visitor on a phone reads, next to the protein.
  const line = settings.tagline !== '' ? settings.tagline : settings.affiliation;

  return (
    <footer className="mobile-bar" data-sheet-open={open}>
      {/* In the order they are on the screen, top to bottom: the controls, then the name and the button. */}
      {/* Behind the open sheet the controls take no presses and no keys. */}
      <div className="mobile-bar__controls" inert={phone && open}>
        {children}
      </div>
      <div className="mobile-bar__identity">
        <Link className="mobile-bar__name" to="/" onClick={goHome}>
          {settings.name}
        </Link>
        {line === '' ? null : <p className="mobile-bar__line">{line}</p>}
      </div>
      <div className="mobile-bar__action">
        <button className="mobile-bar__start" type="button" {...toggle} aria-controls={SHEET_ID} aria-expanded={open} onClick={sheetActions.toggle}>
          {/* Both words are always there, one of them unseen, so the button keeps its width. */}
          <span className="mobile-bar__word" aria-hidden={open} data-shown={!open}>
            {wording.mobile.getStarted}
          </span>
          <span className="mobile-bar__word" aria-hidden={!open} data-shown={open}>
            {wording.mobile.close}
          </span>
        </button>
      </div>
    </footer>
  );
}
