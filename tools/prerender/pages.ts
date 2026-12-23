// The list of pages the build writes as HTML files: one for every address
// that shows something.
//
//   /                          index.html
//   /igem/                     igem/index.html             a menu section that is shown
//   /igem/igem-2025/           igem/igem-2025/index.html   an item of such a section
//   /about/  /contact/         about/index.html ...        the two pages, when shown
//   /view/  /view/1UBQ/        view/1UBQ/index.html        the molecule viewer: the four proteins that
//                                                          come with the site and every pdbId an item names
//   (anything else)            404.html                    what GitHub Pages sends for an address with no file
//                                                          (the viewer with any other PDB id, a mistyped address)
//
// Hidden things have no page: an item that still says TODO, a section with
// "show: no", an item of a hidden section. The route table decides that
// (src/routing/routes.ts); this file only adds what each page is called and
// how it describes itself to search engines and link previews.

import { fillLabel } from '../../src/content/fill.ts';
import { htmlToText } from '../../src/content/search.ts';
import type { SiteContent, SiteItem } from '../../src/content/types.ts';
import type { Routes } from '../../src/routing/routes.ts';
import { clipText, siteDescription } from '../content/head.ts';

export type PageKind = 'home' | 'section' | 'item' | 'page' | 'view' | 'not-found';

/** Which preview picture a page gets (tools/prerender/ogImage.ts draws them). */
export type PageCard =
  | { kind: 'site' }
  | { kind: 'section'; section: string }
  | { kind: 'item'; slug: string };

export interface PrerenderPage {
  kind: PageKind;
  /** The address without the base path, slash at the end: "/", "/igem/", "/view/1UBQ/". */
  sitePath: string;
  /** The file inside the finished site. */
  file: string;
  /** What <App initialPath> is given to draw this page's HTML. */
  renderPath: string;
  /**
   * True: the HTML is put into the page and the browser attaches the live site
   * to it. False: the page is written with nothing drawn in it, and the site
   * draws itself from the address once it runs; the HTML is only added for
   * browsers without JavaScript. That is so for 404.html (the address is not
   * known until a browser asks) and for the molecule viewer's pages: drawn
   * beforehand they would show the folding view and start the simulation, only
   * to put both away a moment later.
   */
  drawn: boolean;
  title: string;
  description: string;
  /** For link previews: an item is an "article", everything else a "website". */
  ogType: 'website' | 'article';
  card: PageCard;
  /** Listed for search engines. The viewer's pages and 404.html are not. */
  listed: boolean;
  /** Gets the schema.org description of the person (start page and About). */
  aboutPerson: boolean;
}

// The PDB ids of the proteins that come with the site. (Kept with the routes: the site writes /view/<id>/
// into the address bar for exactly the structures that get a page here.)
export { BUNDLED_PDB_IDS } from '../../src/routing/routes.ts';

/** An address that no page has, used to draw the "page not found" text. */
export const NOT_FOUND_PATH = '/page-not-found/';

function fileFor(sitePath: string): string {
  return `${sitePath.replace(/^\/+/, '')}index.html`;
}

/** The running text of a page or item, without its headings ("Bio", "Education"): what a description is made from. */
export function bodyText(html: string): string {
  const text = html
    .replace(/<h[1-6][\s>][\s\S]*?<\/h[1-6]>/gi, ' ')
    // The small sign after a link to another website, and the words a screen reader says with it.
    .replace(/<span class="(?:ui-glyph text-link-sign|visually-hidden)"[^>]*>[\s\S]*?<\/span>/g, '')
    // Tags inside a sentence go without leaving a gap ("<em>word</em>." stays "word."); paragraphs stay apart.
    .replace(/<\/?(?:a|abbr|b|code|em|i|mark|s|small|span|strong|sub|sup|u)(?:\s[^>]*)?>/gi, '');
  return htmlToText(text);
}

function describeItem(item: SiteItem, site: SiteContent): string {
  if (item.summary !== null && item.summary.trim() !== '') return clipText(item.summary);
  const text = bodyText(item.html);
  if (text !== '') return clipText(text);
  return clipText(
    fillLabel(site.wording.sharing.itemDescription, {
      type: site.wording.types[item.type],
      name: site.settings.name,
      date: item.date.display,
      title: item.title,
    }),
  );
}

/** Every page to write, start page first, 404.html last. */
export function listPages(site: SiteContent, routes: Routes): PrerenderPage[] {
  const { settings, wording } = site;
  const home = siteDescription(settings) || settings.name;
  const pages: PrerenderPage[] = [];
  const titleOf = (sitePath: string): string => routes.titleFor(routes.parseSitePath(sitePath));
  const itemsAt = new Map(site.items.map((item) => [item.path, item]));
  const viewIds: string[] = routes.viewPageIds();

  for (const route of routes.all()) {
    const sitePath = routes.sitePathFor({ path: route.path });
    const common = { sitePath, file: fileFor(sitePath), renderPath: sitePath, drawn: true, title: titleOf(sitePath), listed: true };
    if (route.kind === 'home') {
      pages.push({ ...common, kind: 'home', description: home, ogType: 'website', card: { kind: 'site' }, aboutPerson: true });
    } else if (route.kind === 'section') {
      const section = settings.menu.find((entry) => entry.id === route.section);
      const titles = site.items.filter((item) => item.section === route.section).map((item) => item.title);
      const description = clipText(
        fillLabel(wording.sharing.sectionDescription, { section: section?.name ?? '', name: settings.name, titles: titles.join(', '), count: titles.length }),
      );
      pages.push({ ...common, kind: 'section', description, ogType: 'website', card: { kind: 'section', section: route.section }, aboutPerson: false });
    } else if (route.kind === 'item') {
      const item = itemsAt.get(route.path);
      if (!item) continue;
      pages.push({ ...common, kind: 'item', description: describeItem(item, site), ogType: 'article', card: { kind: 'item', slug: item.slug }, aboutPerson: false });
    } else if (route.kind === 'page') {
      const text = bodyText(site.pages[route.page].html);
      pages.push({
        ...common,
        kind: 'page',
        description: text === '' ? home : clipText(text),
        ogType: 'website',
        card: { kind: 'site' },
        aboutPerson: route.page === 'about',
      });
    }
  }

  // The molecule viewer: /view/ (waiting for an id) and one page per structure the site itself links to.
  for (const id of ['', ...viewIds]) {
    const sitePath = id === '' ? '/view/' : `/view/${id}/`;
    pages.push({
      kind: 'view',
      sitePath,
      file: fileFor(sitePath),
      // Without JavaScript there is no viewer: such a browser gets the start page.
      renderPath: '/',
      drawn: false,
      title: titleOf(sitePath),
      description: clipText(fillLabel(id === '' ? wording.sharing.viewerEmptyDescription : wording.sharing.viewerDescription, { id, name: settings.name })),
      ogType: 'website',
      card: { kind: 'site' },
      listed: false,
      aboutPerson: false,
    });
  }

  pages.push({
    kind: 'not-found',
    sitePath: NOT_FOUND_PATH,
    file: '404.html',
    renderPath: NOT_FOUND_PATH,
    drawn: false,
    title: titleOf(NOT_FOUND_PATH),
    description: wording.content.pageNotFoundText,
    ogType: 'website',
    card: { kind: 'site' },
    listed: false,
    aboutPerson: false,
  });
  return pages;
}
