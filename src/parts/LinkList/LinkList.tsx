// LinkList: a tidy list of links, one per line: the link's name on the left
// and, in grey on the right, where it leads (the website, the email address
// or the file). Used for the links of an item and on the Contact page.
// A website opens in a new tab; an email address opens the mail program.
// Safe to change: the look in LinkList.css. The links themselves are in
// my-site/settings.yml (links) and in each item's own file (links).
import type { JSX } from 'react';
import type { SiteLink } from '../../content';
import { SiteLinkAnchor } from '../shared/SiteLinkAnchor';
import { linkDetail } from './linkDetail';
import './LinkList.css';

export interface LinkListProps {
  links: readonly SiteLink[];
  /** The id of the heading that names the list ("Links"). */
  labelledBy?: string;
  /** Or its name, when there is no heading on screen. */
  label?: string;
  /**
   * Always show where each link leads in full (the Contact page): in a narrow
   * column it moves to a line of its own instead of being cut short with "…".
   */
  full?: boolean;
}

export function LinkList({ links, labelledBy, label, full = false }: LinkListProps): JSX.Element | null {
  if (links.length === 0) return null;
  return (
    <ul className={full ? 'link-list link-list--full' : 'link-list'} aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : label}>
      {links.map((link) => (
        <li key={`${link.name} ${link.href}`}>
          <SiteLinkAnchor className="link-list__link" link={link}>
            <span className="link-list__name">{link.name}</span>
            <span className="link-list__detail">{linkDetail(link)}</span>
            {/* Websites get a small arrow after them; the others get its width in space, so the grey texts end in one column. */}
            {link.kind === 'web' ? null : <span className="link-list__no-arrow" aria-hidden="true" />}
          </SiteLinkAnchor>
        </li>
      ))}
    </ul>
  );
}
