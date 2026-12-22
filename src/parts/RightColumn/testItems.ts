/**
 * testItems: made-up items for the tests of the content column. Not part of
 * the site: nothing here is ever shown to a visitor.
 */
import type { SiteImage, SiteItem } from '../../content/types';

export function testItem(over: Partial<SiteItem> & { slug: string }): SiteItem {
  return {
    file: `projects/${over.slug}.md`,
    section: 'research',
    type: 'project',
    title: `Title of ${over.slug}`,
    date: { raw: '2025', year: 2025, sortKey: 20250000, display: '2025' },
    summary: null,
    role: null,
    authors: null,
    venue: null,
    links: [],
    image: null,
    pdbId: null,
    featured: false,
    html: '',
    path: `/research/${over.slug}`,
    ...over,
  };
}

export function testDate(year: number, month?: number, day?: number): SiteItem['date'] {
  return {
    raw: [year, month, day].filter((part) => part !== undefined).join('-'),
    year,
    month,
    day,
    sortKey: year * 10000 + (month ?? 0) * 100 + (day ?? 0),
    display: [day, month, year].filter((part) => part !== undefined).join('.'),
  };
}

export const TEST_PICTURE: SiteImage = {
  kind: 'image',
  variants: [
    { width: 112, height: 63, url: '/img/abc-112.webp' },
    { width: 640, height: 360, url: '/img/abc-640.webp' },
    { width: 1280, height: 720, url: '/img/abc-1280.webp' },
  ],
  width: 1280,
  height: 720,
  alt: 'A gel with four lanes',
};
