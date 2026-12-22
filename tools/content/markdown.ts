// Turns the Markdown text of a content file or page into HTML at build time.
//
//  - Raw HTML typed into a file is shown as text, never run.
//  - Links to other websites open in a new tab.
//  - A paragraph, list item, heading or table row that contains the word TODO
//    is left out, and reported so it can be listed under "Still to do".
//  - In pages, headings get an id so the menu can link to them.

import MarkdownIt from 'markdown-it';
import type { PageHeading, SiteImage } from '../../src/content/types';
import { hasTodo, preview } from './text';

export interface DroppedText {
  /** Line in the file, counting from 1. */
  line?: number;
  /** "paragraph", "list item", "heading", "table row" or "code block". */
  kind: string;
  /** The first few words, to help find it. */
  start: string;
}

export interface RenderOptions {
  /** Line number, in the real file, of the first line of this text. */
  firstLine: number;
  /** Give headings an id and collect the "##" ones. */
  headingIds: boolean;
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
  /** Links to files/… that do not exist. */
  missingFiles: { name: string; line?: number }[];
}

const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

type Token = ReturnType<typeof md.parse>[number];

function attr(token: Token, name: string): string {
  const value = token.attrGet(name);
  return value === null || value === undefined ? '' : String(value);
}

function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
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
  walk(md.parse(body, {}));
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
  const parsed = md.parse(body, env);
  const { tokens, dropped } = dropTodos(parsed, options.firstLine);
  const headings: PageHeading[] = [];
  const missingFiles: RenderResult['missingFiles'] = [];

  if (options.headingIds) {
    const used = new Set<string>();
    tokens.forEach((token, i) => {
      if (token.type !== 'heading_open') return;
      const text = plainText(tokens[i + 1]);
      let id = slugify(text);
      for (let n = 2; used.has(id); n++) id = `${slugify(text)}-${n}`;
      used.add(id);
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
        const href = attr(token, 'href');
        const file = localFile(href);
        if (isExternal(href)) {
          token.attrSet('target', '_blank');
          token.attrSet('rel', 'noopener');
        } else if (file !== null) {
          if (options.fileExists(file)) token.attrSet('href', `${options.base}files/${encodeURI(file)}`);
          else missingFiles.push({ name: file, line });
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
      if (token.children) walk(token.children);
    }
  };
  walk(tokens);

  const html = md.renderer.render(tokens, md.options, env).trim();
  return { html, headings, dropped, missingFiles };
}

/** One line of text with *emphasis* and [links](…), without a surrounding paragraph. */
export function renderInline(text: string): string {
  const tokens = md.parseInline(text, {});
  for (const token of tokens) {
    for (const child of token.children ?? []) {
      if (child.type === 'link_open' && isExternal(attr(child, 'href'))) {
        child.attrSet('target', '_blank');
        child.attrSet('rel', 'noopener');
      }
    }
  }
  return md.renderer.render(tokens, md.options, {}).trim();
}
