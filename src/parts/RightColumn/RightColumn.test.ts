// The parts of the content column, written to HTML the way the prerenderer
// will do it (no browser), with made-up items and with the real content.
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';
import { countLabel, featuredItems, fill, metaLine, pages, sectionName, settings, site, visibleItems, visibleSections, wording } from '../../content';
import { RouterProvider, VIEW_MODE_AVAILABLE, routes } from '../../routing';
import { FeaturedCard } from '../FeaturedCard/FeaturedCard';
import { ItemDetail } from '../ItemDetail/ItemDetail';
import { LinkList } from '../LinkList/LinkList';
import { ItemImage, PlaceholderImage, THUMB_SIZE } from '../PlaceholderImage/PlaceholderImage';
import { ProjectCard } from '../ProjectCard/ProjectCard';
import { TEST_PICTURE, testDate, testItem } from './testItems';

/** What React writes for a piece of text. */
function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

const at = (initialPath: string, part: ReactElement): string => renderToString(createElement(RouterProvider, { initialPath, children: part }));
const page = (initialPath: string): string => /<main[^>]*>([\s\S]*)<\/main>/.exec(renderToString(createElement(App, { initialPath })))?.[1] ?? '';
const count = (html: string, piece: string): number => html.split(piece).length - 1;

const bare = testItem({ slug: 'bare', title: 'A bare item', date: testDate(2024) });
const full = testItem({
  slug: 'full',
  title: 'Everything <filled> in',
  type: 'publication',
  section: 'publications',
  path: '/publications/full',
  date: testDate(2025, 10, 25),
  summary: 'One sentence.',
  role: 'Wet lab',
  authors: 'Example A, Example B',
  venue: 'Journal of Tests',
  image: TEST_PICTURE,
  pdbId: '1UBQ',
  html: '<p>The body text.</p>',
  links: [
    { name: 'DOI', address: 'https://doi.org/10.1/x', href: 'https://doi.org/10.1/x', kind: 'web' },
    { name: 'Write to me', address: 'a@example.org', href: 'mailto:a@example.org', kind: 'email' },
  ],
});

describe('pictures', () => {
  it('a thumbnail is the smallest file at a fixed size, fetched late, and says nothing to screen readers on a card', () => {
    const html = renderToString(createElement(ItemImage, { image: TEST_PICTURE, shape: 'thumb', decorative: true }));
    expect(html).toContain('src="/img/abc-112.webp"');
    expect(html).toContain(`width="${THUMB_SIZE}"`);
    expect(html).toContain(`height="${THUMB_SIZE}"`);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt=""');
    expect(html).not.toContain('srcSet');
  });
  it('a large picture offers every size, says how wide it is shown, and reserves its space', () => {
    const html = renderToString(createElement(ItemImage, { image: TEST_PICTURE, shape: 'full', eager: true }));
    expect(html).toContain('srcSet="/img/abc-112.webp 112w, /img/abc-640.webp 640w, /img/abc-1280.webp 1280w"');
    expect(html).toContain(`sizes="(min-width: 1100px) ${settings.layout.contentWidth}px, 100vw"`);
    expect(html).toContain('width="1280"');
    expect(html).toContain('height="720"');
    expect(html).toContain('alt="A gel with four lanes"');
    expect(html).toContain('loading="eager"');
  });
  it('no picture, or a picture that could not be found: a plate with the year, never an <img>', () => {
    for (const image of [null, { kind: 'placeholder', alt: 'x' } as const]) {
      const html = renderToString(createElement(ItemImage, { image, shape: 'thumb', mark: '2024', decorative: true }));
      expect(html).not.toContain('<img');
      expect(html).toContain('item-image--empty');
      expect(html).toContain('>2024<');
      expect(html).toContain('aria-hidden="true"');
    }
  });
  it('a plate that stands alone has a name for screen readers', () => {
    const html = renderToString(createElement(PlaceholderImage, { shape: 'wide' }));
    expect(html).toContain('role="img"');
    expect(html).toContain(`aria-label="${escaped(wording.content.placeholderImageAlt)}"`);
  });
});

describe('cards', () => {
  it('a compact card is one link to the item, with title, kind and date', () => {
    const html = at('/', createElement(ProjectCard, { item: full }));
    expect(count(html, '<a ')).toBe(1);
    expect(html).toMatch(new RegExp(`^<a[^>]*class="project-card"[^>]*href="${routes.hrefFor({ path: full.path })}"`));
    expect(html).toContain(escaped(full.title));
    expect(html).toContain(escaped(metaLine(full)));
    expect(html.endsWith('</a>')).toBe(true);
  });
  it('a compact card without a picture shows the year in its place', () => {
    const html = at('/', createElement(ProjectCard, { item: bare }));
    expect(html).toContain('item-image--empty');
    expect(html).toContain('>2024<');
  });
  it('a featured card is one link with picture, title, kind, date and summary', () => {
    const html = at('/', createElement(FeaturedCard, { item: full }));
    expect(count(html, '<a ')).toBe(1);
    expect(html).toContain(`href="${routes.hrefFor({ path: full.path })}"`);
    expect(html).toContain('<img');
    expect(html).toContain(escaped(full.title));
    expect(html).toContain(escaped(metaLine(full)));
    expect(html).toContain('One sentence.');
  });
  it('a featured card without picture or summary shows neither, and no empty frame', () => {
    const html = at('/', createElement(FeaturedCard, { item: bare }));
    expect(html).not.toContain('featured-card__media');
    expect(html).not.toContain('featured-card__summary');
    expect(html).not.toContain('item-image');
  });
  it('cards keep the molecule viewer open (?view=) in their links', () => {
    const html = at('/?view=1ubq', createElement(ProjectCard, { item: full }));
    expect(html).toContain(`href="${routes.hrefFor({ path: full.path, view: '1UBQ' })}"`);
  });
});

describe('an open item', () => {
  it('shows everything that is filled in', () => {
    const html = at('/publications/full/', createElement(ItemDetail, { item: full }));
    expect(html).toMatch(/<h1[^>]*data-route-focus[^>]*>Everything &lt;filled&gt; in<\/h1>/);
    expect(html).toContain(escaped(metaLine(full)));
    expect(html).toContain('One sentence.');
    expect(html).toContain('<img');
    for (const [label, value] of [
      [wording.content.role, 'Wet lab'],
      [wording.content.authors, 'Example A, Example B'],
      [wording.content.venue, 'Journal of Tests'],
    ]) {
      expect(html).toContain(`<dt>${escaped(label)}</dt><dd>${value}</dd>`);
    }
    expect(html).toContain('<p>The body text.</p>');
    expect(html).toContain('href="https://doi.org/10.1/x"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('href="mailto:a@example.org"');
    expect(html).toContain('doi.org/10.1/x');
  });
  it('leaves out, without empty labels, everything that is not', () => {
    const html = at('/research/bare/', createElement(ItemDetail, { item: bare }));
    expect(html).toContain('A bare item');
    for (const piece of ['<dl', '<dt', '<img', 'item-image', 'rich-text', 'link-list', 'item-detail__summary', 'item-detail__actions', '<ul']) {
      expect(html).not.toContain(piece);
    }
    for (const label of [wording.content.role, wording.content.authors, wording.content.venue, wording.content.links, wording.content.showStructure]) {
      expect(html).not.toContain(`>${escaped(label)}<`);
    }
  });
  it('Back is a real link to the list of the item\'s section', () => {
    const section = site.settings.menu.find((entry) => entry.id === 'publications');
    const html = at('/publications/full/', createElement(ItemDetail, { item: full }));
    expect(html).toMatch(new RegExp(`<a[^>]*class="back-link"[^>]*href="${routes.hrefFor({ path: section?.path ?? '/' })}"`));
    expect(html).toContain(escaped(wording.content.back));
  });
  it('"Show structure" leads to the same address with ?view=<PDB id>', () => {
    const html = at('/publications/full/', createElement(ItemDetail, { item: full, structureButton: true }));
    const href = routes.hrefFor({ path: full.path, view: '1UBQ' });
    expect(href).toContain('?view=1UBQ');
    expect(html).toContain(`href="${href}"`);
    expect(html).toContain(escaped(wording.content.showStructure));
    // While that structure is open, the link says so.
    expect(at('/publications/full/?view=1ubq', createElement(ItemDetail, { item: full, structureButton: true }))).toMatch(/<a[^>]*aria-current="page"[^>]*item-detail__structure/);
  });
  it('"Show structure" is offered only once the molecule viewer is on the site', () => {
    const html = at('/publications/full/', createElement(ItemDetail, { item: full }));
    expect(html.includes('item-detail__structure')).toBe(VIEW_MODE_AVAILABLE);
    expect(at('/publications/full/', createElement(ItemDetail, { item: full, structureButton: false }))).not.toContain(escaped(wording.content.showStructure));
  });
});

describe('a list of links', () => {
  it('is nothing at all when there are no links', () => {
    expect(renderToString(createElement(LinkList, { links: [] }))).toBe('');
  });
});

describe('the content column with the site\'s own content', () => {
  const categories = visibleSections().filter((entry) => ['research', 'publications', 'igem', 'talks-and-awards'].includes(entry.id));

  it('the start page: one heading for the page, the search field, the categories with their numbers', () => {
    const html = page('/');
    expect(count(html, 'data-route-focus')).toBe(1);
    // The start page's heading carries the name of the person the site is about ("so my name is findable in search").
    expect(html).toMatch(new RegExp(`<h1[^>]*data-route-focus[^>]*>${escaped(fill(wording.content.homeHeading, { name: settings.name, page: sectionName('home') }))}</h1>`));
    expect(fill(wording.content.homeHeading, { name: settings.name, page: sectionName('home') })).toContain(settings.name);
    if (visibleItems().length === 0) {
      expect(html).toContain(escaped(wording.content.nothingYet));
      return;
    }
    expect(html).toContain('type="search"');
    expect(html).toContain(`aria-label="${escaped(wording.content.categories)}"`);
    // "All" is the open category and carries the number of all items.
    expect(html).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${routes.hrefFor({ path: '/' })}"[^>]*><span[^>]*>${escaped(wording.content.allCategories)}</span><span[^>]*>${visibleItems().length}</span>`));
    for (const entry of categories) {
      const inside = visibleItems().filter((item) => item.section === entry.id).length;
      expect(html).toMatch(new RegExp(`<a[^>]*href="${routes.hrefFor({ path: entry.path })}"[^>]*><span[^>]*>${escaped(entry.name)}</span><span[^>]*>${inside}</span>`));
    }
  });

  it('the start page: at most featured-count big cards, then every other item under "Recent", none shown twice', () => {
    const html = page('/');
    const featured = featuredItems().slice(0, settings.featuredCount);
    const rest = visibleItems().filter((item) => !featured.includes(item));
    expect(count(html, 'class="featured-card"')).toBe(featured.length);
    expect(html.includes(`>${escaped(wording.content.featured)}<`)).toBe(featured.length > 0);
    expect(count(html, 'class="project-card"')).toBe(rest.length);
    expect(html.includes(`>${escaped(wording.content.recent)}<`)).toBe(rest.length > 0 || featured.length === 0);
    // Every item is on the page exactly once: as a big card or as a compact one.
    for (const item of visibleItems()) {
      const href = `href="${routes.hrefFor({ path: item.path })}"`;
      expect(count(html, `class="featured-card" ${href}`) + count(html, `class="project-card" ${href}`)).toBe(1);
    }
    // Newest first.
    const order = rest.map((item) => html.indexOf(`class="project-card" href="${routes.hrefFor({ path: item.path })}"`));
    expect(order.every((position) => position >= 0)).toBe(true);
    const dates = rest.map((item) => item.date.sortKey);
    expect([...dates].sort((a, b) => b - a)).toEqual(dates);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('a section\'s page: that category is the open one, only its items, no featured cards, headed by their number', () => {
    for (const entry of categories) {
      const html = page(`${entry.path}/`);
      const inside = visibleItems().filter((item) => item.section === entry.id);
      expect(html).toMatch(new RegExp(`<h1[^>]*data-route-focus[^>]*>${escaped(entry.name)}</h1>`));
      expect(html).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${routes.hrefFor({ path: entry.path })}"`));
      expect(html).not.toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${routes.hrefFor({ path: '/' })}"`));
      expect(count(html, 'class="featured-card"')).toBe(0);
      expect(count(html, 'class="project-card"')).toBe(inside.length);
      expect(html).toContain(`>${escaped(countLabel(inside.length))}</h2>`);
      expect(html).not.toContain(`>${escaped(wording.content.recent)}<`);
    }
  });

  it('every item\'s own page shows its title once, as the heading', () => {
    for (const item of visibleItems()) {
      const html = page(`${item.path}/`);
      expect(count(html, 'data-route-focus')).toBe(1);
      expect(html).toContain(`>${escaped(item.title)}</h1>`);
      expect(html.includes('<dt>')).toBe([item.role, item.authors, item.venue].some((value) => value !== null && value !== ''));
      expect(html.includes('item-detail__structure')).toBe(VIEW_MODE_AVAILABLE && item.pdbId !== null);
    }
  });

  it('About: the text with its headings, and "Download CV" only when there is a CV', () => {
    const html = page('/about/');
    expect(html).toContain(pages.about.html);
    for (const heading of pages.about.headings) expect(html).toContain(`id="${heading.id}"`);
    expect(html.includes(escaped(wording.content.downloadCv))).toBe(site.cv !== null);
    if (site.cv) expect(html).toContain(`href="${site.cv.url}"`);
  });

  it('About: opens with a Back link to the start page, like an item does, and one title', () => {
    const html = page('/about/');
    expect(html).toMatch(new RegExp(`<a[^>]*class="back-link"[^>]*href="${routes.hrefFor({ path: '/' })}"[^>]*>.*?${escaped(wording.content.back)}`));
    expect(count(html, 'data-route-focus')).toBe(1);
    expect(count(html, '<h1')).toBe(1);
  });

  it('Contact (when it is shown): its text and every link that is filled in', () => {
    if (!visibleSections().some((entry) => entry.id === 'contact')) return;
    const html = page('/contact/');
    if (pages.contact.html !== '') expect(html).toContain(pages.contact.html);
    for (const link of settings.links) expect(html).toContain(`href="${escaped(link.href)}"`);
    expect(html).not.toContain(escaped(wording.content.downloadCv));
  });

  it('an unknown address: a friendly message and a link to the start page', () => {
    const html = page('/no-such-page/');
    expect(html).toMatch(new RegExp(`<h1[^>]*data-route-focus[^>]*>${escaped(wording.content.pageNotFound)}</h1>`));
    expect(html).toMatch(new RegExp(`<a[^>]*href="${routes.hrefFor({ path: '/' })}"[^>]*>${escaped(fill(wording.content.goHome, { home: sectionName('home') }))}</a>`));
  });
});
