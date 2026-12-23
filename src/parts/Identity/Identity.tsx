// Identity: who the site belongs to. Two pieces, both placed by LeftColumn:
//   IdentityName     the name, set as the site's wordmark; a link to the start page
//   IdentityDetails  the photo (if one is set), the line under the name, the
//                    bio, and the row of links (Email, GitHub, …, CV); only
//                    what is filled in is shown. The bio shows its first
//                    sentences, always whole ones; when there is more, a
//                    "More" button under it opens the rest (and "Less" closes
//                    it again), so the menu below stays in sight
// Safe to change: the look in Identity.css. The words are in
// my-site/settings.yml: name, tagline, bio, photo, links. The CV link appears
// once my-site/files/cv.pdf exists; its word and "More" / "Less" are in
// my-site/wording.yml (menu: cv, bio-more, bio-less). How much of the bio
// shows at first is decided in bioLead.ts, next to this file.
import { useId, useMemo, useState } from 'react';
import type { JSX } from 'react';
import { settings, site, wording } from '../../content';
import type { SiteImage, SiteLink } from '../../content';
import { Link } from '../../routing';
import { RichText } from '../shared/RichText';
import { SiteLinkAnchor } from '../shared/SiteLinkAnchor';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import '../shared/shared.css';
import { leadOfBio } from './bioLead';
import './Identity.css';

/** The side of the photo on screen, in pixels (Identity.css: .identity__photo). */
const PHOTO_SIZE = 64;

export function IdentityName(): JSX.Element {
  return (
    <p className="identity__name">
      <Link to="/">{settings.name}</Link>
    </p>
  );
}

function Photo({ photo }: { photo: Extract<SiteImage, { kind: 'image' }> }): JSX.Element {
  const smallest = photo.variants[0];
  return (
    <img
      className="identity__photo"
      src={smallest.url}
      srcSet={photo.variants.map((variant) => `${variant.url} ${variant.width}w`).join(', ')}
      sizes={`${PHOTO_SIZE}px`}
      width={PHOTO_SIZE}
      height={PHOTO_SIZE}
      alt={photo.alt}
      decoding="async"
    />
  );
}

/**
 * The bio: its first sentences, and a "More" / "Less" button when there is
 * more to read. The whole bio is in the page either way (search engines and
 * browsers with scripts switched off get all of it); Identity.css hides the
 * rest until "More" is pressed.
 */
function Bio({ html }: { html: string }): JSX.Element {
  const [open, setOpen] = useState(false);
  const { lead, rest } = useMemo(() => leadOfBio(html), [html]);
  const id = useId();

  return (
    <div className="identity__about">
      <p className="identity__bio" id={id} data-open={open}>
        <RichText as="span" html={lead} />
        {rest === '' ? null : <RichText as="span" className="identity__bio-rest" html={rest} />}
      </p>
      {rest === '' ? null : (
        <button className="identity__more" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? wording.menu.bioLess : wording.menu.bioMore}
        </button>
      )}
    </div>
  );
}

export interface IdentityDetailsViewProps {
  /** null: no photo. A photo whose file could not be found is left out too (the build report says so). */
  photo: SiteImage | null;
  /** The one line under the name. '' = none. */
  line: string;
  /** The bio as HTML from the content loader. '' = none. */
  bioHtml: string;
  links: readonly SiteLink[];
  /** Address of the CV file, or null when there is none. */
  cvUrl: string | null;
}

/** The details, drawn from what they are given (IdentityDetails below feeds them from my-site/). */
export function IdentityDetailsView({ photo, line, bioHtml, links, cvUrl }: IdentityDetailsViewProps): JSX.Element | null {
  const picture = photo?.kind === 'image' ? photo : null;
  const hasLinks = links.length > 0 || cvUrl !== null;
  // Nothing filled in yet: no empty box, the toolbar simply follows the name.
  if (!picture && line === '' && bioHtml === '' && !hasLinks) return null;
  return (
    <div className="identity">
      {picture || line !== '' ? (
        <div className="identity__lead">
          {picture ? <Photo photo={picture} /> : null}
          {line === '' ? null : <p className="identity__tagline ui-meta">{line}</p>}
        </div>
      ) : null}
      {bioHtml === '' ? null : <Bio html={bioHtml} />}
      {hasLinks ? (
        <ul className="identity__links" aria-label={wording.content.links}>
          {links.map((link) => (
            <li key={link.name}>
              <SiteLinkAnchor link={link} plain />
            </li>
          ))}
          {cvUrl === null ? null : (
            <li>
              <a href={cvUrl} target="_blank" rel="noopener noreferrer">
                {wording.menu.cv}
                <VisuallyHidden>{` (${wording.accessibility.externalLink})`}</VisuallyHidden>
              </a>
            </li>
          )}
        </ul>
      ) : null}
    </div>
  );
}

export function IdentityDetails(): JSX.Element | null {
  return (
    <IdentityDetailsView
      photo={settings.photo}
      // One line under the name: the tagline, or where Farrel works when there is no tagline.
      line={settings.tagline !== '' ? settings.tagline : settings.affiliation}
      bioHtml={settings.bioHtml}
      links={settings.links}
      cvUrl={site.cv?.url ?? null}
    />
  );
}
