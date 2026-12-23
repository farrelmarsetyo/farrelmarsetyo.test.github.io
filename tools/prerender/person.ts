// The schema.org description of the person the site is about, written into
// the start page and the About page as JSON-LD. Search engines read it to
// connect the name with the site and with the profiles it links to.
//
// Only facts that are in my-site/settings.yml go in, and only when they are
// filled in:
//   name          -> name
//   tagline       -> jobTitle
//   bio           -> description
//   affiliation   -> affiliation
//   photo         -> image
//   links         -> sameAs (web addresses only; never the email address, never a file)
//   site-address  -> url
// Nothing is taken from running text (the About page), so nothing is guessed.
// There is no "alumniOf": settings.yml has no setting that says where Farrel
// studied before, and reading it out of the About text would be guessing.

import type { SiteContent } from '../../src/content/types.ts';
import { siteDescription } from '../content/head.ts';
import { fileUrl } from './address.ts';

export type JsonLd = Record<string, unknown>;

export interface PersonOptions {
  /** The site's full address without a slash at the end, or null when it is not known. */
  address: string | null;
  /** The base path the content's file addresses start with. */
  base: string;
}

/** The Person, without "@context". */
export function personData(site: Pick<SiteContent, 'settings'>, { address, base }: PersonOptions): JsonLd {
  const { settings } = site;
  const person: JsonLd = { '@type': 'Person' };
  if (address !== null) person['@id'] = `${address}/#person`;
  person.name = settings.name;
  if (settings.tagline.trim() !== '') person.jobTitle = settings.tagline.trim();
  const description = siteDescription({ tagline: '', bio: settings.bio });
  if (description !== '') person.description = description;
  if (settings.affiliation.trim() !== '') person.affiliation = { '@type': 'Organization', name: settings.affiliation.trim() };
  if (address !== null) person.url = `${address}/`;
  // A picture needs its full address, so it waits until the site's address is known.
  if (address !== null && settings.photo !== null && settings.photo.kind === 'image') {
    const largest = settings.photo.variants[settings.photo.variants.length - 1];
    if (largest) person.image = fileUrl(address, base, largest.url);
  }
  const profiles = settings.links.filter((link) => link.kind === 'web').map((link) => link.href);
  if (profiles.length > 0) person.sameAs = profiles;
  return person;
}

/** What goes into the page: the person, and on the start page the site itself when its address is known. */
export function personJsonLd(site: Pick<SiteContent, 'settings'>, options: PersonOptions, page: 'home' | 'about'): JsonLd {
  const person = personData(site, options);
  if (page === 'about' || options.address === null) return { '@context': 'https://schema.org', ...person };
  const website: JsonLd = {
    '@type': 'WebSite',
    '@id': `${options.address}/#website`,
    url: `${options.address}/`,
    name: site.settings.name,
    about: { '@id': person['@id'] },
  };
  return { '@context': 'https://schema.org', '@graph': [website, person] };
}

/** The <script> tag. "<" is written as \u003c so that no text can end the tag early. */
export function jsonLdTag(data: JsonLd): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}
