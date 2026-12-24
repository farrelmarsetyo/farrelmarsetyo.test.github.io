/**
 * routes.ts: which address shows what.
 * Farrel: you do not need to open this folder. Addresses come from the file
 * names in my-site/ (projects/igem-2025.md is shown at /igem/igem-2025/).
 *
 *   /                       the start page (featured and recent)
 *   /igem/                  a section's list (research, publications, igem, talks-and-awards, blog)
 *   /igem/igem-2025/        one item
 *   /about/  /contact/      the two pages
 *   anything else           "page not found" (the protein keeps running)
 *
 *   ?view=1UBQ on any address: the middle shows the molecule viewer for that
 *   PDB entry. /view/1UBQ/ is another way to write /?view=1UBQ.
 *   ?view with nothing after it: the molecule viewer, waiting for an id to be
 *   typed. /view/ is another way to write /?view.
 *   On the start page the site itself writes /view/ and /view/1UBQ/ for the
 *   structures that have a page of their own in the finished site (the four
 *   proteins that come with it and every pdbId an item names), because that
 *   page carries the structure's title and link preview. For any other entry
 *   it writes /?view=4HHB: there is no file at /view/4HHB/, and an address
 *   someone copies should not be one the web server answers with "not found".
 *   #education: a heading inside the page.
 *
 * Three ways of writing a place are used in the code:
 *   path   as the content has it: "/", "/igem", "/igem/igem-2025" (item.path, section.path)
 *   href   what goes into a link: base path in front, slash at the end: "/farrel-site/igem/igem-2025/"
 *   SiteLocation   the parsed form: { route, view, hash }
 * This file has no state and never touches the browser, so the prerenderer
 * and the tests can use it as it is.
 */
import { isItemSectionId } from '../content/types';
import type { ItemSectionId, SiteContent, SiteItem } from '../content/types';
import { fillLabel } from '../content/fill';
import { isValidPdbId, pickPdbId } from '../viewer/pdbId';

export type PageId = 'about' | 'contact';

/** What the content column shows. `path` is in content form: no base, no slash at the end ("/" for the start page). */
export type Route =
  | { kind: 'home'; path: '/' }
  | { kind: 'section'; path: string; section: ItemSectionId }
  | { kind: 'item'; path: string; section: ItemSectionId; slug: string }
  | { kind: 'page'; path: string; page: PageId }
  | { kind: 'not-found'; path: string };

export interface SiteLocation {
  route: Route;
  /**
   * View mode: the PDB id in capitals (as typed; it may still turn out not to exist).
   * '' (EMPTY_VIEW) = the molecule viewer with no structure chosen yet. null = Fold mode.
   */
  view: string | null;
  /** The part after "#", without the "#". '' when there is none. */
  hash: string;
}

/** A place to link to. Only `path` is needed. */
export interface LinkTarget {
  /** Content form: item.path, section.path, "/", "/about". A slash at the end is allowed. */
  path: string;
  view?: string | null;
  hash?: string;
}

export interface Routes {
  /** The address the site is served under: "/" or "/repository-name/". */
  readonly base: string;
  /** From the browser's address (base path included) to a location. */
  parse(pathname: string, search?: string, hash?: string): SiteLocation;
  /** The same for an address written without the base path: "/igem/?view=1UBQ#top". */
  parseSitePath(sitePath: string): SiteLocation;
  /** The address for a link or for history.pushState: base in front, slash at the end. */
  hrefFor(target: LinkTarget): string;
  /** The address without the base path: "/igem/igem-2025/". */
  sitePathFor(target: LinkTarget): string;
  /** Every address that shows something, start page first. For the prerenderer and the command palette. */
  all(): Route[];
  /**
   * The structures that have a page of their own at /view/<id>/: the proteins
   * that come with the site and every pdbId an item with a page names.
   */
  viewPageIds(): string[];
  /** What the browser tab says at a location. */
  titleFor(location: SiteLocation): string;
}

/** What `view` is when the molecule viewer is open and no structure has been chosen yet ("?view" in the address). */
export const EMPTY_VIEW = '';

/** The longest view id that is kept. A PDB id has 4 characters; the long form ("pdb_00001ubq") has 12. */
const VIEW_ID_MAX = 16;

/** "1ubq " -> "1UBQ". Anything that cannot be an id at all (empty, strange characters, too long) -> null. */
export function cleanViewId(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const id = raw.trim().toUpperCase();
  if (id !== '' && id.length <= VIEW_ID_MAX && /^[A-Z0-9_]+$/.test(id)) return id;
  // Someone pasted the entry's whole address, or a file name ("…rcsb.org/structure/1UBQ", "1ubq.cif"): the id inside it is meant.
  return pickPdbId(raw)?.id.toUpperCase() ?? null;
}

/**
 * What "?view=..." in an address asks for. No "view" at all: null (Fold mode).
 * "view" with nothing, or with something that cannot be an id at all, after it:
 * the empty viewer, where the visitor reads how to write an id.
 */
function viewFromSearch(params: URLSearchParams): string | null {
  if (!params.has('view')) return null;
  return cleanViewId(params.get('view')) ?? EMPTY_VIEW;
}

/** The view of a link target: an id, the empty viewer, or null (Fold mode). */
function viewOfTarget(view: string | null | undefined): string | null {
  if (view === null || view === undefined) return null;
  return cleanViewId(view) ?? (view.trim() === '' ? EMPTY_VIEW : null);
}

/** Is this the usual 4-character PDB id (a digit, then three letters or digits)? */
export function isPdbId(id: string): boolean {
  return /^[0-9][A-Za-z0-9]{3}$/.test(id);
}

/** "/igem/igem-2025/" -> "/igem/igem-2025"; "" and "/" -> "/"; "/x/index.html" -> "/x". */
export function cleanPath(path: string): string {
  let clean = path.startsWith('/') ? path : `/${path}`;
  clean = clean.replace(/\/{2,}/g, '/').replace(/\/index\.html$/i, '/');
  clean = clean.replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function normaliseBase(base: string): string {
  const withSlashes = `/${base}/`.replace(/\/{2,}/g, '/');
  return withSlashes;
}

/** The PDB ids of the proteins that come with the site (the same four as src/simulation/data). */
export const BUNDLED_PDB_IDS = ['1L2Y', '1YRF', '1PGB', '1UBQ'] as const;

type RoutedItem = Pick<SiteItem, 'path' | 'slug' | 'section' | 'title'> & { pdbId?: string | null };

type RoutedContent = { settings: Pick<SiteContent['settings'], 'menu' | 'name'>; items: readonly RoutedItem[] } & {
  wording: {
    content: Pick<SiteContent['wording']['content'], 'browserTitle' | 'pageNotFound'>;
    viewer: Pick<SiteContent['wording']['viewer'], 'title' | 'browserTitle'>;
  };
};

/**
 * Build the route table from the content. Sections that are hidden in the
 * menu (show: no, or nothing in them yet) have no address, and neither have
 * their items: asking for one gives "page not found".
 */
export function createRoutes(content: RoutedContent, basePath = '/'): Routes {
  const base = normaliseBase(basePath);
  const table = new Map<string, Route>();
  const titles = new Map<string, string>();
  table.set('/', { kind: 'home', path: '/' });

  const shown = content.settings.menu.filter((section) => section.visible);
  for (const section of shown) {
    if (section.id === 'home') continue;
    const path = cleanPath(section.path);
    if (section.id === 'about' || section.id === 'contact') table.set(path, { kind: 'page', path, page: section.id });
    else if (isItemSectionId(section.id)) table.set(path, { kind: 'section', path, section: section.id });
    titles.set(path, section.name);
  }
  const shownIds = new Set<string>(shown.map((section) => section.id));
  const viewPages: string[] = [...BUNDLED_PDB_IDS];
  for (const item of content.items) {
    if (!shownIds.has(item.section)) continue;
    const pdbId = cleanViewId(item.pdbId);
    if (pdbId !== null && !viewPages.includes(pdbId)) viewPages.push(pdbId);
    const path = cleanPath(item.path);
    table.set(path, { kind: 'item', path, section: item.section, slug: item.slug });
    titles.set(path, item.title);
  }

  const lookup = (sitePath: string, search: string, hash: string): SiteLocation => {
    const path = cleanPath(decode(sitePath));
    const params = new URLSearchParams(search);
    const view = viewFromSearch(params);
    const cleanHash = decode(hash.replace(/^#/, ''));
    // /view/1UBQ/ is the start page with the viewer open on that entry; /view/ is the viewer waiting for an id.
    const alias = /^\/view(?:\/([^/]+))?$/.exec(path);
    if (alias) {
      const asked = view !== null && view !== EMPTY_VIEW ? view : (cleanViewId(alias[1]) ?? EMPTY_VIEW);
      return { route: { kind: 'home', path: '/' }, view: asked, hash: cleanHash };
    }
    return { route: table.get(path) ?? { kind: 'not-found', path }, view, hash: cleanHash };
  };

  const sitePathFor = (target: LinkTarget): string => {
    const path = cleanPath(target.path);
    const encoded = path === '/' ? '/' : `${path.split('/').map(encodeURIComponent).join('/')}/`;
    const view = viewOfTarget(target.view);
    const hash = target.hash ? `#${encodeURIComponent(target.hash)}` : '';
    // The start page with the viewer open: the address that has its own page, where there is one.
    if (path === '/' && view !== null && (view === EMPTY_VIEW || viewPages.includes(view))) {
      return `/view/${view === EMPTY_VIEW ? '' : `${encodeURIComponent(view)}/`}${hash}`;
    }
    const query = view === null ? '' : view === EMPTY_VIEW ? '?view' : `?view=${encodeURIComponent(view)}`;
    return `${encoded}${query}${hash}`;
  };

  return {
    base,
    parse(pathname, search = '', hash = '') {
      // A page outside the base path cannot be one of ours.
      const bare = base.slice(0, -1);
      const inside = pathname === bare || pathname.startsWith(base);
      if (!inside) return { route: { kind: 'not-found', path: cleanPath(decode(pathname)) }, view: viewFromSearch(new URLSearchParams(search)), hash: decode(hash.replace(/^#/, '')) };
      return lookup(pathname.slice(bare.length), search, hash);
    },
    parseSitePath(sitePath) {
      const hashAt = sitePath.indexOf('#');
      const hash = hashAt === -1 ? '' : sitePath.slice(hashAt);
      const rest = hashAt === -1 ? sitePath : sitePath.slice(0, hashAt);
      const queryAt = rest.indexOf('?');
      return lookup(queryAt === -1 ? rest : rest.slice(0, queryAt), queryAt === -1 ? '' : rest.slice(queryAt), hash);
    },
    sitePathFor,
    hrefFor(target) {
      return `${base.slice(0, -1)}${sitePathFor(target)}`;
    },
    all() {
      return [...table.values()];
    },
    viewPageIds() {
      return [...viewPages];
    },
    titleFor(location) {
      const { route, view } = location;
      const { name } = content.settings;
      // The molecule viewer is what the visitor is looking at: the tab is named after the structure.
      if (view !== null) {
        const viewer = content.wording.viewer;
        // Something that cannot be a PDB id ("ubiquitin") is not called an entry in the tab either.
        const page = view === EMPTY_VIEW || !isValidPdbId(view) ? viewer.title : fillLabel(viewer.browserTitle, { id: view });
        return fillLabel(content.wording.content.browserTitle, { page, name });
      }
      if (route.kind === 'home') return content.settings.name;
      const page = route.kind === 'not-found' ? content.wording.content.pageNotFound : (titles.get(route.path) ?? '');
      return page === '' ? content.settings.name : fillLabel(content.wording.content.browserTitle, { page, name: content.settings.name });
    },
  };
}
