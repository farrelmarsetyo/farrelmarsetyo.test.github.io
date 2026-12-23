// Searching the content: used by the menu filter, the search box of the
// content column and the command palette, so that all three find the same
// things for the same words.
//
//   matches('igem 2025', item.title)             every typed word must appear somewhere
//   rank('fold', 'Fold ubiquitin')               bigger is better, 0 = no match
//   highlight('Gō model', 'go')                  the text cut into matching and other pieces

import type { SiteItem } from './types';

/** Lower case, accents removed, spaces tidied: "  Gō  Model " -> "go model". */
export function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** The words of a query, normalised. */
export function queryWords(query: string): string[] {
  const clean = normalise(query);
  return clean === '' ? [] : clean.split(' ');
}

/** Does every word of the query appear in at least one of the texts? An empty query matches everything. */
export function matches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const words = queryWords(query);
  if (words.length === 0) return true;
  const hay = normalise(texts.filter((text): text is string => typeof text === 'string').join(' '));
  return words.every((word) => hay.includes(word));
}

/**
 * How well a title (and, less importantly, some extra text) fits the query.
 * 0 = no match. A title that starts with the query beats a word that starts
 * with it, which beats a match in the middle, which beats a match in the
 * extra text only.
 */
export function rank(query: string, title: string, extra = ''): number {
  const words = queryWords(query);
  if (words.length === 0) return 1;
  const name = normalise(title);
  const rest = normalise(extra);
  let total = 0;
  for (const word of words) {
    const at = name.indexOf(word);
    if (at === 0) total += 8;
    else if (at > 0 && name[at - 1] === ' ') total += 5;
    else if (at > 0) total += 3;
    else if (rest.includes(word)) total += 1;
    else return 0;
  }
  // A shorter title is the closer match.
  return total + 1 / (1 + name.length);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The words of a piece of HTML, without the tags: "<p>Go <em>model</em></p>" -> "Go model". */
export function htmlToText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
      if (name.startsWith('#')) {
        const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Everything about an item that a visitor might type, apart from its title:
 * summary, role, authors, where it was published, its kind (pass the name the
 * site shows, "iGEM project"; left out, the plain type), its date, its PDB id
 * and the text of its page.
 */
export function itemSearchText(item: SiteItem, typeLabel: string = item.type): string {
  return [item.summary, item.role, item.authors, item.venue, typeLabel, item.date.display, item.pdbId, htmlToText(item.html)]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' ');
}

/**
 * The words of a page, heading by heading: for each "## heading" (by its id)
 * the text under it, and under '' the text above the first heading (the whole
 * page when it has no headings). So that a search for a word that only appears
 * in the text of About ("Japanese") leads to the heading it stands under.
 */
export function pageSearchText(html: string): Record<string, string> {
  const heading = /<h2\b[^>]*\bid="([^"]+)"[^>]*>/g;
  const starts: { id: string; at: number }[] = [];
  for (let found = heading.exec(html); found !== null; found = heading.exec(html)) starts.push({ id: found[1], at: found.index });
  const out: Record<string, string> = { '': htmlToText(starts.length > 0 ? html.slice(0, starts[0].at) : html) };
  starts.forEach((start, i) => {
    out[start.id] = htmlToText(html.slice(start.at, i + 1 < starts.length ? starts[i + 1].at : html.length));
  });
  return out;
}

// ---------------------------------------------------------------------------
// Showing which letters matched
// ---------------------------------------------------------------------------

/** A piece of text with accents and case removed, and for each letter of the result where it came from. */
function fold(text: string): { folded: string; start: number[]; end: number[] } {
  let folded = '';
  const start: number[] = [];
  const end: number[] = [];
  for (let i = 0; i < text.length; ) {
    const letter = String.fromCodePoint(text.codePointAt(i) ?? 0);
    const plain = letter
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    for (let k = 0; k < plain.length; k++) {
      start.push(i);
      end.push(i + letter.length);
    }
    folded += plain;
    i += letter.length;
  }
  return { folded, start, end };
}

/**
 * The parts of `text` that the typed words matched, as [from, to) positions
 * in `text`, in order and never overlapping. Each word marks the place the
 * ranking looked at, its first appearance; with `everywhere` it marks every
 * place the word appears (the menu filter does that).
 */
export function matchRanges(text: string, query: string, everywhere = false): [number, number][] {
  const words = queryWords(query);
  if (words.length === 0) return [];
  const { folded, start, end } = fold(text);
  const found: [number, number][] = [];
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = everywhere ? folded.indexOf(word, at + word.length) : -1) {
      let to = end[at + word.length - 1];
      // An accent written as a separate sign after its letter belongs to the letter.
      while (to < text.length && /[\u0300-\u036f]/.test(text[to])) to++;
      found.push([start[at], to]);
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const range of found) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

export interface TextPiece {
  text: string;
  /** True for the letters that were typed. */
  match: boolean;
}

/**
 * `text` cut into matched and unmatched pieces, ready to draw.
 *   highlight('Fold Ubiquitin', 'ubi')            Fold | Ubi | quitin
 *   highlight('iGEM 2025', 'gem 20', true)        i | GEM | ' ' | 20 | 25
 */
export function highlight(text: string, query: string, everywhere = false): TextPiece[] {
  const ranges = matchRanges(text, query, everywhere);
  if (ranges.length === 0) return [{ text, match: false }];
  const pieces: TextPiece[] = [];
  let at = 0;
  for (const [from, to] of ranges) {
    if (from > at) pieces.push({ text: text.slice(at, from), match: false });
    pieces.push({ text: text.slice(from, to), match: true });
    at = to;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), match: false });
  return pieces;
}
