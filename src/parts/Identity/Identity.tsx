// Identity: who the site belongs to. Two pieces, both placed by LeftColumn:
//   IdentityName     the name, set as the site's wordmark; a link to the start page
//   IdentityDetails  the photo (if one is set), the line under the name, the
//                    bio, and the row of links (Email, GitHub, …, CV); only
//                    what is filled in is shown. The bio shows its first
//                    three lines; when it is longer, a "More" button under it
//                    opens the rest (and "Less" closes it again), so the menu
//                    below stays in sight
// Safe to change: the look in Identity.css. The words are in
// my-site/settings.yml: name, tagline, bio, photo, links. The CV link appears
// once my-site/files/cv.pdf exists; its word and "More" / "Less" are in
// my-site/wording.yml (menu: cv, bio-more, bio-less). How many lines of the
// bio show at first is in Identity.css (.identity__bio).
import { useEffect, useId, useRef, useState } from 'react';
import type { JSX } from 'react';
import { settings, site, wording } from '../../content';
import type { SiteImage, SiteLink } from '../../content';
import { Link } from '../../routing';
import { RichText } from '../shared/RichText';
import { SiteLinkAnchor } from '../shared/SiteLinkAnchor';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import '../shared/shared.css';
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
 * A bio with more characters than this does not fit in three lines of even the
 * widest menu column, so "More" is written into the page from the start. It is
 * only the first guess: once the page is on screen the real lines are measured.
 */
const LONG_BIO = 150;

/** The bio: its first lines, and a "More" / "Less" button when there is more to read. */
function Bio({ html }: { html: string }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(() => html.replace(/<[^>]*>/g, '').length > LONG_BIO);
  const text = useRef<HTMLParagraphElement>(null);
  const id = useId();

  // Is anything cut off? Measured whenever the column changes width. While the
  // bio is open nothing is cut, so the answer from before is kept ("Less" stays).
  useEffect(() => {
    const element = text.current;
    if (!element || open) return undefined;
    const measure = (): void => {
      // Not on screen right now (its column is hidden): keep the answer from before.
      if (element.clientHeight === 0) return;
      setCut(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, html]);

  return (
    <div className="identity__about">
      {/* A link inside the hidden lines that gets the keyboard must be visible: the bio opens. */}
      <p
        className="identity__bio"
        id={id}
        ref={text}
        data-open={open}
        onFocus={(event) => {
          if (event.target.matches(':focus-visible')) setOpen(true);
        }}
      >
        <RichText as="span" html={html} />
      </p>
      {cut || open ? (
        <button className="identity__more" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? wording.menu.bioLess : wording.menu.bioMore}
        </button>
      ) : null}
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
