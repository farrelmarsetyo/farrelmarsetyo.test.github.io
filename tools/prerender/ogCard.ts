// Draws a preview picture ("Open Graph image"): the card that WhatsApp,
// LinkedIn, Slack and others show when a link to the site is pasted.
//
// It is made to look like the site: the background, text, grey and accent
// colours and the typeface from my-site/settings.yml, a thin line between two
// columns, and on the right the backbone of the protein that folds when the
// site opens, as a chain of beads (backbone.ts).
//
//   +--------------------------------------+------------------+
//   | label (grey)                         |                  |
//   | Title, large and bold, up to         |     protein      |
//   | four lines                           |     backbone     |
//   | subtitle (optional)                  |                  |
//   | footer (grey)                        |                  |
//   +--------------------------------------+------------------+
//
// This file only writes SVG text. ogImage.ts turns it into a PNG.

import type { Palette } from '../../src/content/types.ts';
import { backboneTrace } from './backbone.ts';
import type { BackboneModel, TraceBox } from './backbone.ts';
import type { OutlineFont } from './outlineFont.ts';
import { OG_HEIGHT, OG_WIDTH } from './pageHead.ts';

export interface CardText {
  /** Small grey line at the top, e.g. "iGEM project · 2025". May be empty. */
  label: string;
  /** The large line(s): the name, or the title of the item. */
  title: string;
  /** Normal-sized text under the title, e.g. the tagline. May be empty. */
  subtitle: string;
  /** Small grey line at the bottom, e.g. the name and the site's address. May be empty. */
  footer: string;
}

export interface CardOptions {
  colours: Palette;
  font: OutlineFont;
  /** The protein whose backbone is drawn on the right, or null to leave that column empty. */
  protein: BackboneModel | null;
}

const MARGIN = 72;
/** Where the thin line between the two columns is. */
const DIVIDER = 780;
const TEXT_WIDTH = DIVIDER - 2 * MARGIN;
const SMALL = 26;
const SUBTITLE = 30;
/** Title sizes to try, largest first, with the most lines allowed at that size. */
const TITLE_SIZES: readonly (readonly [number, number])[] = [
  [72, 3],
  [60, 3],
  [50, 4],
  [42, 4],
];
const LINE_HEIGHT = 1.2;

/**
 * Breaks text into lines of at most `perLine` characters, at spaces. A word
 * longer than a line is cut. More than `maxLines`: the last line ends in "…".
 */
export function wrapText(text: string, perLine: number, maxLines: number): string[] {
  const width = Math.max(4, Math.floor(perLine));
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter((word) => word !== '');
  const lines: string[] = [];
  let line = '';
  for (let word of words) {
    while ([...word].length > width) {
      // A very long word (an address, a chemical name): fill up the line and go on with the rest.
      const room = line === '' ? width : width - [...line].length - 1;
      if (room < 4) {
        lines.push(line);
        line = '';
        continue;
      }
      const head = [...word].slice(0, room).join('');
      lines.push(line === '' ? head : `${line} ${head}`);
      line = '';
      word = [...word].slice(room).join('');
    }
    if (line === '') line = word;
    else if ([...line].length + 1 + [...word].length <= width) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line !== '') lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = [...kept[maxLines - 1]];
  kept[maxLines - 1] = `${last.slice(0, Math.min(last.length, width - 1)).join('').replace(/[\s,;:.–—-]+$/, '')}…`;
  return kept;
}

/** The largest title size at which the whole title fits, with its lines. The smallest size is cut with "…" if it must be. */
export function fitTitle(title: string, advance: number): { size: number; lines: string[] } {
  for (const [size, maxLines] of TITLE_SIZES) {
    const perLine = Math.floor(TEXT_WIDTH / (advance * size));
    const lines = wrapText(title, perLine, 99);
    const wordCut = title.split(/\s+/).some((word) => [...word].length > perLine);
    if (lines.length <= maxLines && !wordCut) return { size, lines };
  }
  const [size, maxLines] = TITLE_SIZES[TITLE_SIZES.length - 1];
  return { size, lines: wrapText(title, Math.floor(TEXT_WIDTH / (advance * size)), maxLines) };
}

/** Where the protein drawing goes: the right column, with room around it. */
export const PROTEIN_BOX: TraceBox = {
  x: DIVIDER + 64,
  y: MARGIN + 16,
  width: OG_WIDTH - DIVIDER - 2 * 64,
  height: OG_HEIGHT - 2 * (MARGIN + 16),
};

/** Where an item's own picture goes: the whole right column, from the thin line to the edge. */
export const PICTURE_PANEL = { x: DIVIDER + 1, y: 0, width: OG_WIDTH - DIVIDER - 1, height: OG_HEIGHT } as const;

/** The whole card as SVG text. */
export function cardSvg(text: CardText, { colours, font, protein }: CardOptions): string {
  const parts: string[] = [
    `<rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${colours.background}"/>`,
    // The thin line between the columns, as on the site.
    `<rect x="${DIVIDER}" y="0" width="1" height="${OG_HEIGHT}" fill="${colours.line}"/>`,
    // The one spot of the accent colour.
    `<rect x="${MARGIN}" y="${MARGIN}" width="40" height="6" fill="${colours.accent}"/>`,
  ];
  const smallPerLine = Math.floor(TEXT_WIDTH / (font.advance * SMALL));
  let y = MARGIN + 6 + 52;
  if (text.label.trim() !== '') {
    parts.push(font.line(wrapText(text.label, smallPerLine, 1)[0] ?? '', MARGIN, y, SMALL, 400, colours.muted));
    y += 30;
  }
  const footer = text.footer.trim() === '' ? [] : wrapText(text.footer, smallPerLine, 1);
  const subtitleLines = text.subtitle.trim() === '' ? [] : wrapText(text.subtitle, Math.floor(TEXT_WIDTH / (font.advance * SUBTITLE)), 3);
  const title = fitTitle(text.title, font.advance);
  y += title.size * 0.82;
  for (const line of title.lines) {
    parts.push(font.line(line, MARGIN, Math.round(y), title.size, 700, colours.text));
    y += title.size * LINE_HEIGHT;
  }
  y += SUBTITLE * 0.5 - title.size * (LINE_HEIGHT - 1);
  // The subtitle gives way when the title needs the room.
  const footerTop = OG_HEIGHT - MARGIN - (footer.length > 0 ? SMALL + 24 : 0);
  for (const line of subtitleLines) {
    if (y + SUBTITLE * 0.3 > footerTop) break;
    parts.push(font.line(line, MARGIN, Math.round(y), SUBTITLE, 400, colours.text));
    y += SUBTITLE * 1.35;
  }
  if (footer.length > 0) parts.push(font.line(footer[0], MARGIN, OG_HEIGHT - MARGIN, SMALL, 400, colours.muted));
  if (protein) parts.push(backboneTrace(protein, PROTEIN_BOX, { ink: colours.text, paper: colours.background }));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">${parts.filter((part) => part !== '').join('')}</svg>`;
}
