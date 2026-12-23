// Turns the Markdown text of a content file or page into HTML at build time.
//
//  - Raw HTML typed into a file is shown as text, never run.
//  - Links to other websites open in a new tab, carry the same small arrow as
//    the site's other outside links and say so to screen readers. An address
//    typed without https:// ("www.example.org") gets it.
//  - Links to other pages of this site ("/about/") get the site's base path in front.
//  - A link that is none of these ("igem-2025", "../about", "#no-such-heading")
//    would lead nowhere: it is handed back so the loader can say so.
//  - A link the loader can only judge once every page is known (a page of this
//    site, a file, an address that is not complete) carries a key until then.
//    settleLinks() then keeps it, gives it the address that was meant, or
//    leaves the words without a link. A link the build knows is dead is never
//    published.
//  - A paragraph, list item, heading or table row that contains the word TODO
//    is left out, and reported so it can be listed under "Still to do".
//  - Headings get an id so they can be linked to (/about/#education). An id
//    never repeats one the page itself uses (see RESERVED_IDS).

import MarkdownIt from 'markdown-it';
import type { PageHeading, SiteImage } from '../../src/content/types.ts';
import { hasTodo, looksLikeTodo, preview } from './text.ts';
import { doiOf, isBareWebAddress } from './values.ts';

export interface DroppedText {
  /** Line in the file, counting from 1. */
  line?: number;
  /** "paragraph", "list item", "heading", "table row" or "code block". */
  kind: string;
  /** The first few words, to help find it. */
  start: string;
}

/**
 * Ids the page around the text already uses (the reading area, the menu, the
 * phone sheet, the app's root). A heading called "Content" becomes "content-2"
 * so that the "Skip to content" link and the menu keep pointing at the right
 * thing. A heading's id is plain words joined by single hyphens. Ids the app
 * makes up while running never look like that, and the menu's own rows have
 * two hyphens in a row ("menu--about", see src/parts/NavTree/treeModel.ts).
 */
export const RESERVED_IDS: readonly string[] = ['content', 'fold-readout-percent', 'fold-readout-phase', 'root', 'site-menu', 'site-sheet'];

/** How a link to another website is marked: the words come from wording.yml. */
export interface ExternalLinkMark {
  /** The small sign after the link's words (wording.yml, signs: external). */
  sign: string;
  /** Read aloud after the link's own words, e.g. "opens in a new tab". */
  spoken: string;
}

export interface RenderOptions {
  /** Line number, in the real file, of the first line of this text. */
  firstLine: number;
  /** Give headings an id and collect the "##" ones. */
  headingIds: boolean;
  /** How links to other websites are marked. Left out: no mark, only the new tab. */
  external?: ExternalLinkMark;
  /** The site's base path, e.g. "/". */
  base: string;
  /** Pictures used in the text that were found and resized, by the name typed. */
  images: Map<string, SiteImage>;
  /** Whether a file exists in my-site/files. */
  fileExists: (name: string) => boolean;
}

export interface RenderResult {
  html: string;
  /** The "## headings", in order. */
  headings: PageHeading[];
  dropped: DroppedText[];
  /** Links to files/… that do not exist. `key`: see settleLinks. */
  missingFiles: { name: string; line?: number; key: string }[];
  /** Links to other pages of this site, as typed ("/about/#education"). */
  siteLinks: { href: string; line?: number; key: string }[];
  /** Links that are neither a full address nor start with / ("igem-2025", "../about/"): they lead nowhere. */
  relativeLinks: { href: string; line?: number; key: string }[];
  /** Links to a heading of the same text ("#results") that the text does not have. */
  missingAnchors: { hash: string; line?: number; known: string[] }[];
  /** Slips that leave odd signs on the page: see TextSlip. */
  slips: TextSlip[];
}

/**
 * Something in a text that is shown on the page as typed, signs and all,
 * although it was clearly meant as something else:
 *  - 'unread': a link or picture whose round brackets could not be read
 *    ("[poster](files/my poster.pdf)": an address cannot contain spaces);
 *  - 'heading': "##Results", a heading without the space after the # signs;
 *  - 'todo': a paragraph that starts "To do:" in small letters.
 */
export interface TextSlip {
  kind: 'unread' | 'heading' | 'todo';
  /** The piece of text in question. */
  text: string;
  line?: number;
}

/** "![The gel](Gel Photo 1.jpg)": a picture whose file name has spaces in it. */
const SPACED_PICTURE = /(!\[[^\]\n]*\]\()([^()<>\n]*\s[^()<>\n]*)(\))/g;

/**
 * A picture name with spaces ("WhatsApp Image 2025-01-01.jpeg") works after
 * "image:" and "photo:", so it has to work inside a text too. Markdown only
 * reads such a name between < and >, so they are put around it here. The
 * lines stay the same lines, so line numbers in messages stay right.
 * A title in quotes after the name (`![alt](name.jpg "a title")`) is kept.
 */
function prepare(body: string): string {
  return body.replace(SPACED_PICTURE, (whole, open: string, target: string, close: string) => {
    // The name may be followed by a title in quotes: ![alt](name.jpg "A title")
    const titled = /^(.*?)(\s+(?:"[^"]*"|'[^']*'))$/.exec(target.trim());
    const name = (titled ? titled[1] : target).trim();
    const title = titled ? titled[2] : '';
    if (!/\s/.test(name) || !isLocalImage(name)) return whole;
    return `${open}<${name}>${title}${close}`;
  });
}

/** A link or picture that Markdown did not understand and left as plain signs. */
const UNREAD = /!?\[[^\]]*\]\([^)]*\)/;

const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

type Token = ReturnType<typeof md.parse>[number];

function attr(token: Token, name: string): string {
  const value = token.attrGet(name);
  return value === null || value === undefined ? '' : String(value);
}

function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

/** "/about/" or "/igem/igem-2025": another page of this site, written from the top. */
function isSitePage(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//');
}

/** Puts the site's base path in front: "/about/" -> "/repository-name/about/". */
function withBase(href: string, base: string): string {
  return `${base.replace(/\/+$/, '')}${href}`;
}

/** mailto:, tel: and the like: left to the browser as typed. */
function hasScheme(href: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(href);
}

/**
 * Sorts out the address of one link. Returns where the link leads nowhere:
 * 'relative' ("igem-2025", "../about/") or 'anchor' ("#results").
 * An address without https:// is completed here.
 */
function tidyLink(token: Token): 'ok' | 'relative' | 'anchor' {
  const href = attr(token, 'href');
  if (isExternal(href) || isSitePage(href) || localFile(href) !== null) return 'ok';
  // "//example.org/x": another website, in a form browsers understand. Left as typed.
  if (href.startsWith('//')) return 'ok';
  if (href.startsWith('#')) return 'anchor';
  // "10.1234/abcd" or "doi:10.1234/abcd": a DOI as printed on the paper.
  const doi = doiOf(decodeHref(href));
  if (doi !== null) {
    token.attrSet('href', `https://doi.org/${encodeURI(doi)}`);
    return 'ok';
  }
  if (hasScheme(href)) return 'ok';
  if (isBareWebAddress(href)) {
    token.attrSet('href', `https://${href}`);
    return 'ok';
  }
  return 'relative';
}

/** The attribute that carries a link's key until settleLinks() has dealt with it. */
const KEY_ATTRIBUTE = 'data-link-check';
let nextKey = 1;

/** Gives a link a key of its own, so the loader can come back to it. */
function keyFor(token: Token): string {
  const key = `link${nextKey++}`;
  token.attrSet(KEY_ATTRIBUTE, key);
  return key;
}

/**
 * Finishes the links that carry a key. `decide` is asked for each one:
 *  - a text: the address the link gets instead of the one typed;
 *  - null: the link leads nowhere, so its words are kept and the link is dropped;
 *  - undefined: the link is fine as it is.
 * No key is left in the HTML afterwards.
 */
export function settleLinks(html: string, decide: (key: string) => string | null | undefined): string {
  if (!html.includes(KEY_ATTRIBUTE)) return html;
  const keyed = new RegExp(`<a ([^>]*?) ?${KEY_ATTRIBUTE}="(link\\d+)"([^>]*)>([\\s\\S]*?)</a>`, 'g');
  return html.replace(keyed, (_whole, before: string, key: string, after: string, words: string) => {
    const decision = decide(key);
    if (decision === null) return words;
    let attributes = `${before}${after}`;
    if (decision !== undefined) attributes = attributes.replace(/href="[^"]*"/, `href="${md.utils.escapeHtml(decision)}"`);
    return `<a ${attributes}>${words}</a>`;
  });
}

function decodeHref(href: string): string {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
}

function localFile(href: string): string | null {
  const m = /^(?:\.?\/)?files\/(.+)$/.exec(href);
  return m ? decodeURI(m[1]) : null;
}

function isLocalImage(src: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('//');
}

/** The names of the pictures a text refers to with ![…](name.jpg). */
export function imagesIn(body: string): { name: string; alt: string; line?: number }[] {
  const found: { name: string; alt: string; line?: number }[] = [];
  let line: number | undefined;
  const walk = (tokens: Token[]) => {
    for (const token of tokens) {
      if (token.map) line = token.map[0];
      if (token.type === 'image') {
        const src = attr(token, 'src');
        if (isLocalImage(src)) found.push({ name: decodeURI(src), alt: token.content, line });
      }
      if (token.children) walk(token.children);
    }
  };
  walk(md.parse(prepare(body), {}));
  return found;
}

function plainText(inline: Token): string {
  if (!inline.children) return inline.content;
  return inline.children
    .filter((t) => t.type === 'text' || t.type === 'code_inline')
    .map((t) => t.content)
    .join('')
    .trim();
}

function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'section' : slug;
}

/**
 * Marks the links to other websites in one run of inline tokens: new tab, no
 * referrer, and (when `mark` is given) the sign and the spoken words before
 * the closing tag. The sign looks the same as on every other outside link of
 * the site (classes ui-glyph and text-link-sign in shared.css).
 */
function markExternalLinks(children: Token[], mark: ExternalLinkMark | undefined): void {
  const open: boolean[] = [];
  for (let i = 0; i < children.length; i++) {
    const token = children[i];
    if (token.type === 'link_open') {
      const external = isExternal(attr(token, 'href'));
      open.push(external);
      if (external) {
        token.attrSet('target', '_blank');
        token.attrSet('rel', 'noopener noreferrer');
      }
    } else if (token.type === 'link_close') {
      const external = open.pop() ?? false;
      if (!external || !mark) continue;
      const NewToken = token.constructor as new (type: string, tag: string, nesting: number) => Token;
      const sign = new NewToken('html_inline', '', 0);
      sign.content =
        `<span class="ui-glyph text-link-sign" aria-hidden="true">${md.utils.escapeHtml(mark.sign)}</span>` +
        `<span class="visually-hidden"> (${md.utils.escapeHtml(mark.spoken)})</span>`;
      children.splice(i, 0, sign);
      i++;
    }
  }
}

const KINDS: Record<string, string> = {
  paragraph_open: 'paragraph',
  heading_open: 'heading',
  list_item_open: 'list item',
  tr_open: 'table row',
  table_open: 'table',
  fence: 'code block',
  code_block: 'code block',
};

/** Removes every block that contains TODO. Returns what was removed. */
function dropTodos(tokens: Token[], firstLine: number): { tokens: Token[]; dropped: DroppedText[] } {
  const remove = new Array<boolean>(tokens.length).fill(false);
  const dropped: DroppedText[] = [];
  const closeOf = new Map<number, number>();
  const open: number[] = [];

  tokens.forEach((token, i) => {
    if (token.nesting === 1) open.push(i);
    else if (token.nesting === -1) closeOf.set(open.pop()!, i);
  });

  const stack: number[] = [];
  tokens.forEach((token, i) => {
    if (token.nesting === 1) {
      stack.push(i);
      return;
    }
    if (token.nesting === -1) {
      stack.pop();
      return;
    }
    if (!hasTodo(token.content) || remove[i]) return;

    // What to take out: the list item or table row the TODO sits in if there
    // is one, otherwise the paragraph or heading around it.
    let target = i;
    let chosen = -1;
    for (let s = stack.length - 1; s >= 0; s--) {
      const type = tokens[stack[s]].type;
      if (type === 'list_item_open' || type === 'tr_open') {
        chosen = stack[s];
        break;
      }
    }
    if (chosen >= 0 && tokens[chosen].type === 'tr_open') {
      // A TODO in the header row takes the whole table with it.
      const head = stack.find((s) => tokens[s].type === 'thead_open');
      if (head !== undefined) chosen = stack.find((s) => tokens[s].type === 'table_open') ?? chosen;
    }
    if (chosen < 0 && stack.length > 0) chosen = stack[stack.length - 1];
    if (chosen >= 0) target = chosen;
    if (remove[target]) return;

    const end = closeOf.get(target) ?? target;
    for (let k = target; k <= end; k++) remove[k] = true;
    const map = tokens[target].map ?? token.map;
    dropped.push({
      line: map ? map[0] + firstLine : undefined,
      kind: KINDS[tokens[target].type] ?? 'paragraph',
      start: preview(token.content),
    });
  });

  let kept = tokens.filter((_, i) => !remove[i]);
  if (dropped.length === 0) return { tokens: kept, dropped };

  // Lists, quotes and tables that are now empty go too.
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i + 1 < kept.length; i++) {
      if (kept[i].nesting === 1 && kept[i + 1].nesting === -1 && kept[i].level === kept[i + 1].level) {
        kept.splice(i, 2);
        changed = true;
        i = Math.max(-1, i - 2);
      }
    }
    // A table left with only its header row says nothing.
    for (let i = 0; i < kept.length; i++) {
      if (kept[i].type !== 'table_open') continue;
      const end = kept.findIndex((t, k) => k > i && t.type === 'table_close' && t.level === kept[i].level);
      if (end > i && !kept.slice(i, end).some((t) => t.type === 'tbody_open')) {
        kept.splice(i, end - i + 1);
        changed = true;
      }
    }
  }

  // A heading with nothing left under it would be an empty section.
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < kept.length; i++) {
      const token = kept[i];
      if (token.type !== 'heading_open' || token.level !== 0) continue;
      const next = kept[i + 3];
      const rank = Number(token.tag.slice(1));
      const empty =
        next === undefined ||
        (next.type === 'heading_open' && next.level === 0 && Number(next.tag.slice(1)) <= rank);
      if (empty) {
        kept = [...kept.slice(0, i), ...kept.slice(i + 3)];
        changed = true;
        break;
      }
    }
  }

  return { tokens: kept, dropped };
}

export function renderMarkdown(body: string, options: RenderOptions): RenderResult {
  const env = {};
  const parsed = md.parse(prepare(body), env);
  const { tokens, dropped } = dropTodos(parsed, options.firstLine);
  const slips: TextSlip[] = [];
  tokens.forEach((token, i) => {
    if (token.type !== 'inline' || tokens[i - 1]?.type !== 'paragraph_open') return;
    const first = token.map ? token.map[0] + options.firstLine : undefined;
    token.content.split('\n').forEach((text, offset) => {
      const glued = /^(#{2,6})([^\s#].*)$/.exec(text.trim());
      if (glued) slips.push({ kind: 'heading', text: text.trim(), line: first === undefined ? undefined : first + offset });
    });
    if (looksLikeTodo(token.content)) slips.push({ kind: 'todo', text: preview(token.content), line: first });
  });
  const headings: PageHeading[] = [];
  const missingFiles: RenderResult['missingFiles'] = [];

  const siteLinks: RenderResult['siteLinks'] = [];
  const relativeLinks: RenderResult['relativeLinks'] = [];
  const missingAnchors: RenderResult['missingAnchors'] = [];
  /** The ids of this text's own headings. */
  const ownIds: string[] = [];

  if (options.headingIds) {
    const used = new Set<string>(RESERVED_IDS);
    tokens.forEach((token, i) => {
      if (token.type !== 'heading_open') return;
      const text = plainText(tokens[i + 1]);
      let id = slugify(text);
      for (let n = 2; used.has(id); n++) id = `${slugify(text)}-${n}`;
      used.add(id);
      ownIds.push(id);
      token.attrSet('id', id);
      if (token.tag === 'h2' && token.level === 0) headings.push({ id, text });
    });
  }

  let line: number | undefined;
  const walk = (list: Token[]) => {
    for (let i = 0; i < list.length; i++) {
      const token = list[i];
      if (token.map) line = token.map[0] + options.firstLine;
      if (token.type === 'link_open') {
        const kind = tidyLink(token);
        const href = attr(token, 'href');
        const file = localFile(href);
        if (kind === 'relative') {
          relativeLinks.push({ href, line, key: keyFor(token) });
        } else if (kind === 'anchor') {
          let hash = href.slice(1);
          try {
            hash = decodeURIComponent(hash);
          } catch {
            // Left as typed.
          }
          if (hash !== '' && !ownIds.includes(hash)) missingAnchors.push({ hash, line, known: ownIds });
        } else if (isExternal(href)) {
          // Marked below, together with the other links of the same line.
        } else if (file !== null) {
          if (options.fileExists(file)) token.attrSet('href', `${options.base}files/${encodeURI(file)}`);
          else missingFiles.push({ name: file, line, key: keyFor(token) });
        } else if (isSitePage(href)) {
          siteLinks.push({ href, line, key: keyFor(token) });
          token.attrSet('href', withBase(href, options.base));
        }
      }
      if (token.type === 'image') {
        const src = attr(token, 'src');
        const image = isLocalImage(src) ? options.images.get(decodeURI(src)) : undefined;
        if (isLocalImage(src)) {
          if (image && image.kind === 'image') {
            const largest = image.variants[image.variants.length - 1];
            token.attrSet('src', largest.url);
            token.attrSet('srcset', image.variants.map((v) => `${v.url} ${v.width}w`).join(', '));
            token.attrSet('sizes', '(min-width: 700px) 640px, 100vw');
            token.attrSet('width', String(image.width));
            token.attrSet('height', String(image.height));
            token.attrSet('loading', 'lazy');
            token.attrSet('decoding', 'async');
          } else {
            // Not found (already reported): leave the picture out, keep the text.
            token.type = 'text';
            token.tag = '';
            token.content = '';
            token.attrs = null;
            token.children = null;
          }
        }
      }
      if (token.type === 'text') {
        const unread = UNREAD.exec(token.content);
        if (unread) slips.push({ kind: 'unread', text: unread[0], line });
      }
      if (token.children) {
        walk(token.children);
        markExternalLinks(token.children, options.external);
      }
    }
  };
  walk(tokens);

  const html = md.renderer.render(tokens, md.options, env).trim();
  return { html, headings, dropped, missingFiles, siteLinks, relativeLinks, missingAnchors, slips };
}

export interface InlineResult {
  html: string;
  /** Links to other pages of this site, as typed. `key`: see settleLinks. */
  siteLinks: { href: string; key: string }[];
  /** Links that lead nowhere: not a full address, not starting with / ("igem-2025", "#heading"). */
  relativeLinks: { href: string; key: string }[];
}

/** One line of text with *emphasis* and [links](…), without a surrounding paragraph. */
export function renderInlineText(text: string, base = '/', external?: ExternalLinkMark): InlineResult {
  const tokens = md.parseInline(text, {});
  const siteLinks: InlineResult['siteLinks'] = [];
  const relativeLinks: InlineResult['relativeLinks'] = [];
  for (const token of tokens) {
    if (!token.children) continue;
    for (const child of token.children) {
      if (child.type !== 'link_open') continue;
      // One line of text has no headings: "#name" leads nowhere either.
      if (tidyLink(child) !== 'ok') relativeLinks.push({ href: attr(child, 'href'), key: keyFor(child) });
      const href = attr(child, 'href');
      if (!isExternal(href) && isSitePage(href)) {
        siteLinks.push({ href, key: keyFor(child) });
        child.attrSet('href', withBase(href, base));
      }
    }
    markExternalLinks(token.children, external);
  }
  return { html: md.renderer.render(tokens, md.options, {}).trim(), siteLinks, relativeLinks };
}

/** The same, only the HTML, with every link kept as typed. */
export function renderInline(text: string, base = '/', external?: ExternalLinkMark): string {
  return settleLinks(renderInlineText(text, base, external).html, () => undefined);
}
