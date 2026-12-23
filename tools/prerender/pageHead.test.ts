import { describe, expect, it } from 'vitest';
import { HEAD_MARKER, PAGE_HEAD_END, PAGE_HEAD_START, replacePageHead, siteHead } from '../content/head.ts';
import { siteFont } from '../content/fonts.ts';
import { loadTestSite } from '../content/testSite.ts';
import { EMPTY_ROOT, undrawnPageHtml } from '../build/notFoundPage.ts';
import { pageHead, robotsTxt, sitemapXml } from './pageHead.ts';
import type { PagePicture } from './pageHead.ts';
import type { PrerenderPage } from './pages.ts';
import { PrerenderProblem, pageHtml } from './prerenderSite.ts';

const ITEM: PrerenderPage = {
  kind: 'item',
  sitePath: '/igem/igem-2025/',
  file: 'igem/igem-2025/index.html',
  renderPath: '/igem/igem-2025/',
  drawn: true,
  title: 'iGEM 2025 · Test Person',
  description: 'A "quoted" <b>summary</b> & more.',
  ogType: 'article',
  card: { kind: 'item', slug: 'igem-2025' },
  listed: true,
  aboutPerson: false,
};
const NOT_FOUND: PrerenderPage = { ...ITEM, drawn: false, kind: 'not-found', sitePath: '/page-not-found/', file: '404.html', title: 'Page not found · Test Person', description: 'Nothing here.', ogType: 'website', listed: false };
const VIEW: PrerenderPage = { ...ITEM, drawn: false, kind: 'view', sitePath: '/view/1UBQ/', file: 'view/1UBQ/index.html', renderPath: '/', listed: false };
const PICTURE: PagePicture = { url: 'https://name.github.io/some-repo/og/igem-2025-12345678.png', type: 'image/png', alt: 'A card' };

describe("a page's own tags in the <head>", () => {
  it('writes title, description, canonical address, Open Graph and Twitter tags when the address is known', () => {
    const head = pageHead(ITEM, { siteName: 'Test Person', address: 'https://name.github.io/some-repo', picture: PICTURE, jsonLd: null });
    expect(head).toContain('<title>iGEM 2025 · Test Person</title>');
    expect(head).toContain('<meta name="description" content="A &quot;quoted&quot; &lt;b&gt;summary&lt;/b&gt; &amp; more." />');
    expect(head).toContain('<link rel="canonical" href="https://name.github.io/some-repo/igem/igem-2025/" />');
    expect(head).toContain('<meta property="og:type" content="article" />');
    expect(head).toContain('<meta property="og:site_name" content="Test Person" />');
    expect(head).toContain('<meta property="og:title" content="iGEM 2025 · Test Person" />');
    expect(head).toContain('<meta property="og:url" content="https://name.github.io/some-repo/igem/igem-2025/" />');
    expect(head).toContain('<meta property="og:image" content="https://name.github.io/some-repo/og/igem-2025-12345678.png" />');
    expect(head).toContain('<meta property="og:image:width" content="1200" />');
    expect(head).toContain('<meta property="og:image:height" content="630" />');
    expect(head).toContain('<meta property="og:image:type" content="image/png" />');
    expect(head).toContain('<meta property="og:image:alt" content="A card" />');
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(head).toContain('<meta name="twitter:image" content="https://name.github.io/some-repo/og/igem-2025-12345678.png" />');
    expect(head).not.toContain('application/ld+json');
    expect(head).not.toContain('noindex');
  });

  it('leaves out what needs a full address when it is not known, and nothing else', () => {
    const head = pageHead(ITEM, { siteName: 'Test Person', address: null, picture: null, jsonLd: null });
    expect(head).toContain('<title>iGEM 2025 · Test Person</title>');
    expect(head).toContain('<meta name="description"');
    expect(head).toContain('<meta property="og:title"');
    expect(head).toContain('<meta property="og:description"');
    expect(head).toContain('<meta name="twitter:card" content="summary" />');
    expect(head).not.toContain('canonical');
    expect(head).not.toContain('og:url');
    expect(head).not.toContain('og:image');
    expect(head).not.toContain('twitter:image');
    // Every address in a tag is a full one: nothing half-written.
    expect(head).not.toMatch(/content="\/[^"]*"/);
  });

  it('gives the molecule viewer its own address, and keeps 404.html out of search engines', () => {
    const view = pageHead(VIEW, { siteName: 'Test Person', address: 'https://name.github.io', picture: null, jsonLd: null });
    expect(view).toContain('<link rel="canonical" href="https://name.github.io/view/1UBQ/" />');
    const missing = pageHead(NOT_FOUND, { siteName: 'Test Person', address: 'https://name.github.io', picture: null, jsonLd: null });
    expect(missing).toContain('<meta name="robots" content="noindex" />');
    expect(missing).not.toContain('canonical');
    expect(missing).not.toContain('og:url');
  });

  it('adds the description of the person where it is asked for, safely', () => {
    const head = pageHead(ITEM, { siteName: 'Test Person', address: null, picture: null, jsonLd: { '@type': 'Person', name: '</script><script>alert(1)' } });
    expect(head).toContain('<script type="application/ld+json">');
    expect(head).not.toContain('</script><script>alert');
    expect(head.match(/<\/script>/g)).toHaveLength(1);
  });
});

describe('sitemap.xml and robots.txt', () => {
  it('lists the pages of the site with their full addresses, not the viewer and not 404.html', () => {
    const xml = sitemapXml([ITEM, VIEW, NOT_FOUND, { ...ITEM, sitePath: '/', file: 'index.html' }], 'https://name.github.io/some-repo');
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml.match(/<loc>/g)).toHaveLength(2);
    expect(xml).toContain('<loc>https://name.github.io/some-repo/igem/igem-2025/</loc>');
    expect(xml).toContain('<loc>https://name.github.io/some-repo/</loc>');
    expect(xml).not.toContain('view');
  });

  it('writes robots.txt only for a site at the top of its domain', () => {
    expect(robotsTxt('https://name.github.io')).toBe('User-agent: *\nAllow: /\n\nSitemap: https://name.github.io/sitemap.xml\n');
    expect(robotsTxt('https://name.github.io/some-repo')).toBeNull();
  });
});

describe('putting a page into the built start page', () => {
  it('index.html marks where title and description go, and the build fills it in per page', async () => {
    const { site } = await loadTestSite();
    const built = `<html><head>\n    ${HEAD_MARKER}\n  </head><body>\n    ${EMPTY_ROOT}\n  </body></html>`.replace(HEAD_MARKER, siteHead(site, siteFont(site.settings.font, process.cwd(), '/'), '/'));
    expect(built).toContain(`${PAGE_HEAD_START}<title>Test Person</title>`);
    expect(built).toContain(PAGE_HEAD_END);
    const html = pageHtml(built, '<title>Another page</title>', '<main>Costs $1 and $& more</main>');
    expect(html).toContain('<title>Another page</title>');
    expect(html).not.toContain('<title>Test Person</title>');
    expect(html).not.toContain(PAGE_HEAD_START);
    expect(html).not.toContain(PAGE_HEAD_END);
    // What applies colours and widths before the first paint is still there, once.
    expect(html.match(/<style id="site-variables">/g)).toHaveLength(1);
    expect(html).toContain('<script>(function(){');
    expect(html).toContain('<div id="root"><main>Costs $1 and $& more</main></div>');
  });

  it('stops with a plain message when the built page is not what it expects', () => {
    expect(() => pageHtml('<html><head></head><body><div id="root"></div></body></html>', '<title>x</title>', '')).toThrow(PrerenderProblem);
    expect(() => pageHtml(`<html><head>${PAGE_HEAD_START}${PAGE_HEAD_END}</head><body></body></html>`, '<title>x</title>', '')).toThrow(/not caused by anything in my-site/);
    expect(replacePageHead('<html></html>', '<title>x</title>')).toBeNull();
  });

  it('404.html and the viewer pages keep the root empty, so the site starts from the real address, and still show a page without JavaScript', () => {
    const shell = `<html><head><title>x</title></head><body>\n    ${EMPTY_ROOT}\n  </body></html>`;
    const html = undrawnPageHtml(shell, '<div class="shell">Page not found, costs $1</div>') ?? '';
    expect(html).toContain(EMPTY_ROOT);
    expect(html).toContain('<noscript><div class="shell">Page not found, costs $1</div></noscript>');
    expect(html.indexOf(EMPTY_ROOT)).toBeLessThan(html.indexOf('<noscript>'));
    expect(undrawnPageHtml('<html><body><div id="root">already drawn</div></body></html>', 'x')).toBeNull();
    // A <noscript> inside the page is unwrapped: nested, it would end the outer one early in a browser with JavaScript.
    const nested = undrawnPageHtml(shell, '<div class="shell"><noscript><p>needs JavaScript</p></noscript><p>after</p></div>') ?? '';
    expect(nested).toContain('<noscript><div class="shell"><p>needs JavaScript</p><p>after</p></div></noscript>');
    expect(nested.match(/<\/noscript>/g)).toHaveLength(1);
  });
});
