// SiteLinkAnchor: one of the links Farrel listed in settings.yml or in a
// content file (Email, GitHub, DOI, Team wiki, …). A website opens in a new
// tab and says so to screen readers; an email address opens the mail program;
// a file from my-site/files is downloaded or opened by the browser.
// Safe to change: nothing here has a look of its own; pass className.
import type { JSX, ReactNode } from 'react';
import { wording } from '../../content';
import type { SiteLink } from '../../content';
import { Glyph } from './Glyph';
import { VisuallyHidden } from './VisuallyHidden';

export interface SiteLinkAnchorProps {
  link: SiteLink;
  className?: string;
  /** Shown instead of the link's own name. */
  children?: ReactNode;
  /** Leave out the small sign after a link that leaves the site. */
  plain?: boolean;
}

export function SiteLinkAnchor({ link, className, children, plain = false }: SiteLinkAnchorProps): JSX.Element {
  if (link.kind !== 'web') {
    return (
      <a className={className} href={link.href}>
        {children ?? link.name}
      </a>
    );
  }
  return (
    <a className={className} href={link.href} target="_blank" rel="noopener noreferrer">
      {children ?? link.name}
      {plain ? null : <Glyph name="external" />}
      <VisuallyHidden> ({wording.accessibility.externalLink})</VisuallyHidden>
    </a>
  );
}
