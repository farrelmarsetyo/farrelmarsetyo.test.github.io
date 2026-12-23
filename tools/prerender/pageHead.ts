// The tags in a page's <head> that differ from page to page: the title, the
// description, the address search engines should keep ("canonical"), and the
// tags that link previews read (Open Graph, used by WhatsApp, LinkedIn, Slack
// and others; "twitter:" for X).
//
// Tags that need the site's full address are only written when it is known
// (tools/prerender/address.ts).

import { escapeHtml } from '../content/head.ts';
import { pageUrl } from './address.ts';
import type { PrerenderPage } from './pages.ts';
import { jsonLdTag } from './person.ts';
import type { JsonLd } from './person.ts';

/** The size every preview picture is made in: what the large link-preview card expects. */
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export interface PagePicture {
  /** The picture's full address. */
  url: string;
  type: 'image/png' | 'image/jpeg';
  alt: string;
}

export interface PageHeadOptions {
  /** The name of the site (the person's name). */
  siteName: string;
  /** The site's full address without a slash at the end, or null. */
  address: string | null;
  /** null when the address is not known (a preview picture needs a full address). */
  picture: PagePicture | null;
  jsonLd: JsonLd | null;
}

function meta(attribute: 'name' | 'property', key: string, content: string): string {
  return `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
}

/** The tags, one per line, ready to stand between the page-head markers. */
export function pageHead(page: PrerenderPage, { siteName, address, picture, jsonLd }: PageHeadOptions): string {
  const url = address === null || page.kind === 'not-found' ? null : pageUrl(address, page.sitePath);
  const tags = [
    `<title>${escapeHtml(page.title)}</title>`,
    page.description === '' ? '' : meta('name', 'description', page.description),
    // 404.html answers for every address that has no page: none of them belongs in a search engine.
    page.kind === 'not-found' ? meta('name', 'robots', 'noindex') : '',
    url === null ? '' : `<link rel="canonical" href="${escapeHtml(url)}" />`,
    meta('property', 'og:type', page.ogType),
    meta('property', 'og:site_name', siteName),
    meta('property', 'og:title', page.title),
    page.description === '' ? '' : meta('property', 'og:description', page.description),
    url === null ? '' : meta('property', 'og:url', url),
    ...(picture === null
      ? [meta('name', 'twitter:card', 'summary')]
      : [
          meta('property', 'og:image', picture.url),
          meta('property', 'og:image:type', picture.type),
          meta('property', 'og:image:width', String(OG_WIDTH)),
          meta('property', 'og:image:height', String(OG_HEIGHT)),
          meta('property', 'og:image:alt', picture.alt),
          meta('name', 'twitter:card', 'summary_large_image'),
          meta('name', 'twitter:image', picture.url),
          meta('name', 'twitter:image:alt', picture.alt),
        ]),
    meta('name', 'twitter:title', page.title),
    page.description === '' ? '' : meta('name', 'twitter:description', page.description),
    jsonLd === null ? '' : jsonLdTag(jsonLd),
  ];
  return tags.filter((tag) => tag !== '').join('\n    ');
}

/** sitemap.xml: the pages a search engine should know about. */
export function sitemapXml(pages: readonly PrerenderPage[], address: string): string {
  const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const entries = pages.filter((page) => page.listed).map((page) => `  <url><loc>${escapeXml(pageUrl(address, page.sitePath))}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

/**
 * robots.txt: everything may be read, and where the sitemap is. Search
 * engines only look for this file at the top of a domain, so it is only
 * written for a site that lives there (null otherwise).
 */
export function robotsTxt(address: string): string | null {
  if (new URL(address).pathname.replace(/\/+$/, '') !== '') return null;
  return `User-agent: *\nAllow: /\n\nSitemap: ${address}/sitemap.xml\n`;
}
