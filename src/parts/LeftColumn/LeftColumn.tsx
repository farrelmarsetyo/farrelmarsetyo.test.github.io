// LeftColumn: the menu column. Top to bottom:
//   the name                          always in sight
//   photo, bio and links              scroll away with the menu
//   the small toolbar                 stays at the top while the menu scrolls
//   the menu, as a tree               scrolls on its own
//   the theme switch                  always in sight, at the bottom (on a
//                                     phone, and in a very low window, it
//                                     comes after the menu and scrolls with it)
// For screen readers the whole column is the site's header ("banner"), with
// the menu inside it.
// Safe to change: the order of the parts and the spacing in LeftColumn.css.
// What it says comes from my-site/settings.yml (name, tagline, bio, photo,
// links, menu) and my-site/wording.yml. Its width is "menu-width" in settings.yml.
import { useRef } from 'react';
import type { JSX } from 'react';
import { IdentityDetails, IdentityName } from '../Identity/Identity';
import { NavTree } from '../NavTree/NavTree';
import { ThemeSwitch } from '../ThemeSwitch/ThemeSwitch';
import { Toolbar } from '../Toolbar/Toolbar';
import '../shared/shared.css';
import { useScrollbarRoom } from '../shared/useScrollbarRoom';
import './LeftColumn.css';

export function LeftColumn(): JSX.Element {
  const column = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // On Windows and Linux a scrollbar takes room beside the menu; on a Mac or a
  // phone it lies over it. Tell the CSS how much room it takes here
  // (--menu-gutter), so that the text keeps the same distance from both edges
  // of the column everywhere.
  useScrollbarRoom(scroller, column, '--menu-gutter');

  return (
    <header className="left-column" ref={column}>
      <div className="left-column__head">
        <IdentityName />
      </div>
      <div className="left-column__scroll ui-scroll" ref={scroller}>
        <IdentityDetails />
        <Toolbar />
        <NavTree />
        {/* Inside the box that scrolls: CSS holds it at the bottom where there is room for that. */}
        <div className="left-column__foot">
          <ThemeSwitch />
        </div>
      </div>
    </header>
  );
}
