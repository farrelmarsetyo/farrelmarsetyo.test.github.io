// BackLink: "<- Back" in the bar at the top of an opened item or page.
// It is a real link to the list the page belongs to (so it works in a new tab
// and without JavaScript). A plain press goes one step back in the browser's
// history instead, to wherever the visitor came from on this site, with the
// list scrolled to where they left it; someone who opened the address directly
// goes to the list.
// Safe to change: the look in shared.css (.back-link). The word is in
// my-site/wording.yml (content: back).
import type { JSX, MouseEvent } from 'react';
import { wording } from '../../content';
import { Link, isPlainPress, router } from '../../routing';
import { Glyph } from './Glyph';
import './shared.css';

export interface BackLinkProps {
  /** Where the link leads when nothing of this site lies behind the page: a section ("/igem") or the start page ("/"). */
  to: string;
}

export function BackLink({ to }: BackLinkProps): JSX.Element {
  const goBack = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!isPlainPress(event)) return;
    event.preventDefault();
    router.back(to);
  };
  return (
    <Link className="back-link" to={to} onClick={goBack}>
      <Glyph name="back" />
      {wording.content.back}
    </Link>
  );
}
