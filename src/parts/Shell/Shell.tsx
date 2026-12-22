// Shell: the frame of the whole site. On a wide screen it is three columns:
// the menu, the protein in the middle, and the content; each scrolls on its
// own and thin lines separate them. On a narrow screen the protein fills the
// screen with a bar at the bottom, and menu and content come up in a sheet.
// Safe to change: spacing in Shell.css. Which side the menu is on and how wide
// the columns are is set in my-site/settings.yml (menu-side, menu-width,
// content-width).
// Do not: render <ProteinStage /> anywhere else, or inside anything that is
// shown only sometimes. It is mounted here once and stays for the whole visit;
// the layout around it changes with CSS only, so the protein never restarts.
import { useEffect, useRef } from 'react';
import type { JSX, MouseEvent } from 'react';
import { settings, wording } from '../../content';
import { useBreakpoint } from '../../state/breakpoint';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { CommandPalette } from '../CommandPalette/CommandPalette';
import { FoldControls } from '../FoldControls/FoldControls';
import { FoldReadout } from '../FoldReadout/FoldReadout';
import { LeftColumn } from '../LeftColumn/LeftColumn';
import { MobileBar } from '../MobileBar/MobileBar';
import { MobileSheet } from '../MobileSheet/MobileSheet';
import { ProteinStage } from '../ProteinStage/ProteinStage';
import { RightColumn } from '../RightColumn/RightColumn';
import '../shared/base.css';
import '../shared/shared.css';
import './Shell.css';
import { CONTENT_ID, RouteEffects, goToContent } from './useRouteEffects';

/** The button in the menu's toolbar that hides the side columns carries this attribute, so focus can return to it. */
export const SIDEBARS_TOGGLE_ATTRIBUTE = 'data-sidebars-toggle';

export function Shell(): JSX.Element {
  const sidebarsHidden = useStore(layoutStore, (s) => s.sidebarsHidden);
  // 'unknown' on the server and in the first render: both sets of controls are
  // written and CSS shows the right one. Afterwards only the one in use stays.
  const breakpoint = useBreakpoint();
  const showButton = useRef<HTMLButtonElement>(null);

  // Hiding the columns hides the button that was pressed. Keep the keyboard on
  // the control that undoes it, and put it back when the columns return.
  const wasHidden = useRef(sidebarsHidden);
  useEffect(() => {
    if (wasHidden.current === sidebarsHidden) return;
    wasHidden.current = sidebarsHidden;
    if (sidebarsHidden) showButton.current?.focus();
    else document.querySelector<HTMLElement>(`[${SIDEBARS_TOGGLE_ATTRIBUTE}]`)?.focus();
  }, [sidebarsHidden]);

  const skip = (event: MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    goToContent();
  };

  // Wide screens: these two are the side columns. Narrow screens: they are the two halves of the sheet.
  const menu = (
    <div className="shell__menu" data-sheet-part="menu" key="menu">
      <LeftColumn />
    </div>
  );
  const content = (
    <div className="shell__content" data-sheet-part="content" key="content">
      <main className="shell__main" id={CONTENT_ID} tabIndex={-1} aria-label={wording.content.label}>
        <RightColumn />
      </main>
      {breakpoint === 'phone' ? null : (
        <div className="shell__controls">
          <FoldControls variant="panel" />
        </div>
      )}
    </div>
  );

  return (
    <div className="shell" data-menu-side={settings.layout.menuSide} data-sidebars={sidebarsHidden ? 'hidden' : 'shown'}>
      <a className="shell__skip" href={`#${CONTENT_ID}`} onClick={skip}>
        {wording.accessibility.skipToContent}
      </a>

      <RouteEffects />

      {/* The Tab key goes through the two side columns from left to right, whichever side the menu is on (menu-side in settings.yml). */}
      <MobileSheet>{settings.layout.menuSide === 'right' ? [content, menu] : [menu, content]}</MobileSheet>

      <section className="shell__stage" aria-label={wording.accessibility.proteinRegion}>
        <ProteinStage />
        <div className="shell__readout">
          <FoldReadout />
        </div>
        <button
          className="ui-button shell__show-sidebars"
          type="button"
          ref={showButton}
          hidden={!sidebarsHidden}
          onClick={() => layoutCommands.setSidebarsHidden(false)}
        >
          {wording.toolbar.showSidebars}
        </button>
      </section>

      <MobileBar>{breakpoint === 'desktop' ? null : <FoldControls variant="bar" />}</MobileBar>

      <CommandPalette />
    </div>
  );
}
