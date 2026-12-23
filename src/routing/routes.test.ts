import { describe, expect, it } from 'vitest';
import { site } from '../content';
import { EMPTY_VIEW, cleanPath, cleanViewId, createRoutes, isPdbId } from './routes';
import type { Routes } from './routes';

/** A small site of its own, so the tests do not depend on what is in my-site/ today. */
const content = {
  settings: {
    name: 'Ada Example',
    menu: [
      { id: 'home', name: 'Home', visible: true, path: '/', count: 3 },
      { id: 'research', name: 'Research', visible: true, path: '/research', count: 1 },
      { id: 'publications', name: 'Papers', visible: false, path: '/publications', count: 1 },
      { id: 'igem', name: 'iGEM', visible: true, path: '/igem', count: 1 },
      { id: 'talks-and-awards', name: 'Talks & awards', visible: false, path: '/talks-and-awards', count: 0 },
      { id: 'about', name: 'About me', visible: true, path: '/about', count: 2 },
      { id: 'contact', name: 'Contact', visible: false, path: '/contact', count: 0 },
    ],
  },
  items: [
    { slug: 'igem-2025', section: 'igem', title: 'iGEM 2025', path: '/igem/igem-2025' },
    { slug: 'crispr screen', section: 'research', title: 'A CRISPR screen', path: '/research/crispr screen' },
    { slug: 'hidden-paper', section: 'publications', title: 'A paper', path: '/publications/hidden-paper' },
  ],
  wording: {
    content: { browserTitle: '{page} | {name}', pageNotFound: 'Page not found' },
    viewer: { title: 'Molecule viewer', browserTitle: '{id} in the viewer' },
  },
} as const satisfies Parameters<typeof createRoutes>[0];

const routesAt = (base: string): Routes => createRoutes(content, base);

describe('small helpers', () => {
  it('cleans paths: one leading slash, none at the end, no index.html', () => {
    expect(cleanPath('')).toBe('/');
    expect(cleanPath('/')).toBe('/');
    expect(cleanPath('igem')).toBe('/igem');
    expect(cleanPath('/igem/')).toBe('/igem');
    expect(cleanPath('/igem//igem-2025///')).toBe('/igem/igem-2025');
    expect(cleanPath('/igem/index.html')).toBe('/igem');
    expect(cleanPath('/index.html')).toBe('/');
  });

  it('cleans view ids', () => {
    expect(cleanViewId(' 1ubq ')).toBe('1UBQ');
    expect(cleanViewId('pdb_00001ubq')).toBe('PDB_00001UBQ');
    expect(cleanViewId('')).toBeNull();
    expect(cleanViewId(null)).toBeNull();
    expect(cleanViewId('1ub<script>')).toBeNull();
    expect(cleanViewId('x'.repeat(40))).toBeNull();
    // The whole address of an entry, or a file name, pasted where an id was meant.
    expect(cleanViewId('https://www.rcsb.org/structure/1ubq')).toBe('1UBQ');
    expect(cleanViewId('1ubq.cif')).toBe('1UBQ');
    expect(cleanViewId('https://example.com/2024/')).toBeNull();
    expect(isPdbId('1UBQ')).toBe(true);
    expect(isPdbId('UBQ1')).toBe(false);
    expect(isPdbId('1UBQX')).toBe(false);
  });
});

describe.each(['/', '/farrel-site/'])('routes under base %s', (base) => {
  const routes = routesAt(base);
  const bare = base.slice(0, -1);

  it('reads every kind of address, with and without the slash at the end', () => {
    for (const slash of ['', '/']) {
      expect(routes.parse(`${bare}/`).route).toEqual({ kind: 'home', path: '/' });
      expect(routes.parse(`${bare}/igem${slash}`).route).toEqual({ kind: 'section', path: '/igem', section: 'igem' });
      expect(routes.parse(`${bare}/igem/igem-2025${slash}`).route).toEqual({ kind: 'item', path: '/igem/igem-2025', section: 'igem', slug: 'igem-2025' });
      expect(routes.parse(`${bare}/about${slash}`).route).toEqual({ kind: 'page', path: '/about', page: 'about' });
    }
    expect(routes.parse(`${bare}/igem/index.html`).route.kind).toBe('section');
    // The base path itself without its slash is the start page too.
    if (bare !== '') expect(routes.parse(bare).route.kind).toBe('home');
  });

  it('writes addresses with the base in front and a slash at the end', () => {
    expect(routes.hrefFor({ path: '/' })).toBe(`${bare}/`);
    expect(routes.hrefFor({ path: '/igem' })).toBe(`${bare}/igem/`);
    expect(routes.hrefFor({ path: '/igem/igem-2025/' })).toBe(`${bare}/igem/igem-2025/`);
    expect(routes.hrefFor({ path: '/about', hash: 'education' })).toBe(`${bare}/about/#education`);
    expect(routes.hrefFor({ path: '/about', view: '1ubq', hash: 'education' })).toBe(`${bare}/about/?view=1UBQ#education`);
    expect(routes.sitePathFor({ path: '/igem/igem-2025' })).toBe('/igem/igem-2025/');
  });

  it('round-trips every known address', () => {
    const all = routes.all();
    expect(all.map((route) => route.path)).toEqual(['/', '/research', '/igem', '/about', '/igem/igem-2025', '/research/crispr screen']);
    for (const route of all) {
      for (const view of [null, '1UBQ']) {
        for (const hash of ['', 'bio']) {
          const href = routes.hrefFor({ path: route.path, view, hash });
          const url = new URL(href, 'https://example.org');
          expect(routes.parse(url.pathname, url.search, url.hash)).toEqual({ route, view, hash });
          expect(routes.parseSitePath(routes.sitePathFor({ path: route.path, view, hash }))).toEqual({ route, view, hash });
        }
      }
    }
  });

  it('handles a file name with a space in it', () => {
    const href = routes.hrefFor({ path: '/research/crispr screen' });
    expect(href).toBe(`${bare}/research/crispr%20screen/`);
    expect(routes.parse(href).route).toMatchObject({ kind: 'item', slug: 'crispr screen' });
  });

  it('answers "not found" for unknown addresses, hidden sections and their items', () => {
    for (const path of ['/nowhere', '/igem/igem-1999', '/publications', '/publications/hidden-paper', '/contact', '/talks-and-awards', '/viewer', '/view/1UBQ/more']) {
      const place = routes.parse(`${bare}${path}/`);
      expect(place.route).toEqual({ kind: 'not-found', path: cleanPath(path) });
    }
    // The viewer state survives on a page that does not exist.
    expect(routes.parse(`${bare}/nowhere/`, '?view=1ubq').view).toBe('1UBQ');
  });

  it('reads ?view= on any address and /view/ID as the start page with the viewer', () => {
    expect(routes.parse(`${bare}/`, '?view=1ubq')).toEqual({ route: { kind: 'home', path: '/' }, view: '1UBQ', hash: '' });
    expect(routes.parse(`${bare}/igem/igem-2025/`, '?view=1YRF', '#top')).toMatchObject({ route: { kind: 'item' }, view: '1YRF', hash: 'top' });
    expect(routes.parse(`${bare}/view/1ubq`)).toEqual({ route: { kind: 'home', path: '/' }, view: '1UBQ', hash: '' });
    expect(routes.parse(`${bare}/view/1ubq/`)).toEqual({ route: { kind: 'home', path: '/' }, view: '1UBQ', hash: '' });
    // Written back in the usual form.
    // On the start page the site writes the address that has a page of its own: the four proteins that
    // come with the site, and a structure an item names. Any other entry has no file at /view/<id>/
    // (the web server would answer "not found"), so it is written as ?view=.
    expect(routes.hrefFor({ path: '/', view: routes.parse(`${bare}/view/1ubq/`).view })).toBe(`${bare}/view/1UBQ/`);
    expect(routes.hrefFor({ path: '/', view: '1ubq', hash: 'top' })).toBe(`${bare}/view/1UBQ/#top`);
    expect(routes.hrefFor({ path: '/', view: '4HHB' })).toBe(`${bare}/?view=4HHB`);
    expect(routes.parse(`${bare}/view/1UBQ/`)).toEqual(routes.parse(`${bare}/`, '?view=1UBQ'));
    expect(routes.viewPageIds()).toEqual(expect.arrayContaining(['1L2Y', '1YRF', '1PGB', '1UBQ']));
    for (const id of routes.viewPageIds()) expect(routes.sitePathFor({ path: '/', view: id })).toBe(`/view/${id}/`);
    // An id that merely looks wrong is kept for the viewer to explain.
    expect(routes.parse(`${bare}/`, '?view=ABCDE').view).toBe('ABCDE');
    expect(routes.parse(`${bare}/`, '?other=1').view).toBeNull();
  });

  it('reads ?view with nothing after it, and /view/, as the viewer waiting for an id', () => {
    for (const search of ['?view', '?view=', '?view=%20']) {
      expect(routes.parse(`${bare}/`, search)).toEqual({ route: { kind: 'home', path: '/' }, view: EMPTY_VIEW, hash: '' });
    }
    expect(routes.parse(`${bare}/igem/`, '?view').view).toBe(EMPTY_VIEW);
    expect(routes.parse(`${bare}/view`)).toEqual({ route: { kind: 'home', path: '/' }, view: EMPTY_VIEW, hash: '' });
    expect(routes.parse(`${bare}/view/`)).toEqual({ route: { kind: 'home', path: '/' }, view: EMPTY_VIEW, hash: '' });
    // Something that cannot be an id at all is never written back into an address: the empty viewer explains what an id is.
    expect(routes.parse(`${bare}/`, '?view=%3Cb%3E').view).toBe(EMPTY_VIEW);
    expect(routes.parse(`${bare}/view/%3Cb%3E/`).view).toBe(EMPTY_VIEW);
    expect(routes.parse(`${bare}/view/`, '?view=1ubq').view).toBe('1UBQ');
    // Written back in one form, and read back as the same thing.
    expect(routes.hrefFor({ path: '/', view: EMPTY_VIEW })).toBe(`${bare}/view/`);
    expect(routes.hrefFor({ path: '/igem', view: EMPTY_VIEW, hash: 'top' })).toBe(`${bare}/igem/?view#top`);
    expect(routes.parseSitePath('/igem/?view#top')).toMatchObject({ route: { kind: 'section' }, view: EMPTY_VIEW, hash: 'top' });
    expect(routes.hrefFor({ path: '/', view: null })).toBe(`${bare}/`);
    // A link target with an id that cannot be written is a link without the viewer.
    expect(routes.hrefFor({ path: '/', view: '<b>' })).toBe(`${bare}/`);
  });

  it('names the browser tab after the page', () => {
    expect(routes.titleFor(routes.parse(`${bare}/`))).toBe('Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/igem/`))).toBe('iGEM | Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/igem/igem-2025/`))).toBe('iGEM 2025 | Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/about/`))).toBe('About me | Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/nowhere/`))).toBe('Page not found | Ada Example');
  });

  it('names the browser tab after the structure while the molecule viewer is shown', () => {
    expect(routes.titleFor(routes.parse(`${bare}/`, '?view=1ubq'))).toBe('1UBQ in the viewer | Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/igem/igem-2025/`, '?view=4HHB'))).toBe('4HHB in the viewer | Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/view/1ubq/`))).toBe('1UBQ in the viewer | Ada Example');
    expect(routes.titleFor(routes.parse(`${bare}/`, '?view'))).toBe('Molecule viewer | Ada Example');
    // Text that cannot be a PDB id is not called an entry in the tab.
    expect(routes.titleFor(routes.parse(`${bare}/`, '?view=ubiquitin'))).toBe('Molecule viewer | Ada Example');
    // A pasted address of the entry's page opens that entry.
    expect(routes.parse(`${bare}/`, '?view=https://www.rcsb.org/structure/1UBQ').view).toBe('1UBQ');
    expect(routes.parse(`${bare}/`, `?view=${encodeURIComponent('https://www.rcsb.org/structure/1UBQ')}`).view).toBe('1UBQ');
  });
});

describe('base path', () => {
  it('does not mistake an address outside the base for one of the site', () => {
    const routes = routesAt('/farrel-site/');
    expect(routes.parse('/igem/').route.kind).toBe('not-found');
    expect(routes.parse('/farrel-site-2/igem/').route.kind).toBe('not-found');
    expect(routes.parse('/').route.kind).toBe('not-found');
  });

  it('accepts a base written without its slashes', () => {
    expect(createRoutes(content, 'farrel-site').base).toBe('/farrel-site/');
    expect(createRoutes(content, '').base).toBe('/');
  });
});

describe('the real content', () => {
  const routes = createRoutes(site, '/');

  it('gives every visible section and every item of a visible section an address that reads back', () => {
    const shown = site.settings.menu.filter((section) => section.visible);
    for (const section of shown) expect(routes.parse(routes.hrefFor({ path: section.path })).route.path).toBe(section.path);
    const shownIds = new Set<string>(shown.map((section) => section.id));
    for (const item of site.items.filter((entry) => shownIds.has(entry.section))) {
      expect(routes.parse(routes.hrefFor({ path: item.path })).route).toEqual({ kind: 'item', path: item.path, section: item.section, slug: item.slug });
    }
    expect(routes.titleFor(routes.parse('/'))).toBe(site.settings.name);
  });
});
