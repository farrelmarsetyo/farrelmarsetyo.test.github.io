// Turns text into drawn shapes, in the typeface chosen in settings.yml.
//
// The preview pictures are drawn as SVG and turned into PNG files by the
// "sharp" package. Sharp can only write text in typefaces that are installed
// on the computer that builds the site, and the site's typeface is not
// installed on GitHub's computers. So the letters are not written as text at
// all: their outlines are read from the font file (the .woff copy in the
// @fontsource package, the same typeface the site serves as .woff2) and put
// into the picture as shapes. The result looks the same wherever it is built.

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Font } from 'opentype.js';
import type { FontId } from '../../src/content/types.ts';
import { FONTS } from '../content/fonts.ts';

export type Weight = 400 | 700;

export interface OutlineFont {
  /** False when the font files could not be read: text is then left to the computer's own monospace typeface. */
  found: boolean;
  /** How far one character moves the pen, as a share of the text size (the typefaces are monospaced). */
  advance: number;
  /** SVG for one line of text. (x, y) is the left end of the baseline. */
  line(text: string, x: number, y: number, size: number, weight: Weight, fill: string): string;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Used when the font files are missing: plain SVG text in whatever monospace typeface the computer has. */
export const SYSTEM_FONT: OutlineFont = {
  found: false,
  advance: 0.6,
  line: (text, x, y, size, weight, fill) =>
    `<text x="${x}" y="${y}" font-family="DejaVu Sans Mono, Menlo, Consolas, monospace" font-size="${size}" font-weight="${weight}" fill="${fill}" xml:space="preserve">${escapeXml(text)}</text>`,
};

// The package is loaded the plain Node way: it offers its functions differently to different loaders.
const opentype = createRequire(import.meta.url)('opentype.js') as typeof import('opentype.js');

function readFont(file: string): Font | null {
  if (!existsSync(file)) return null;
  try {
    const bytes = readFileSync(file);
    return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    return null;
  }
}

/**
 * The outlines of the chosen typeface, regular and bold.
 * `root` is the project folder (where node_modules is).
 */
export function outlineFont(font: FontId, root: string): OutlineFont {
  const chosen = FONTS[font];
  const dir = resolve(root, 'node_modules/@fontsource', chosen.folder, 'files');
  // Most important first: a character is taken from the first file that has it.
  const subsets = [...chosen.subsets].reverse().map((subset) => subset.name);
  const faces: Record<Weight, Font[]> = { 400: [], 700: [] };
  for (const weight of [400, 700] as const) {
    for (const subset of subsets) {
      const face = readFont(resolve(dir, `${chosen.folder}-${subset}-${weight}-normal.woff`));
      if (face) faces[weight].push(face);
    }
  }
  if (faces[400].length === 0 || faces[700].length === 0) return SYSTEM_FONT;
  const first = faces[400][0];
  const advance = (first.charToGlyph('n').advanceWidth ?? first.unitsPerEm * 0.6) / first.unitsPerEm;
  return {
    found: true,
    advance,
    line(text, x, y, size, weight, fill) {
      const paths: string[] = [];
      let pen = x;
      for (const character of text) {
        if (character !== ' ') {
          for (const face of faces[weight]) {
            const glyph = face.charToGlyph(character);
            if (glyph.index === 0) continue;
            const d = glyph.getPath(pen, y, size).toPathData(1);
            if (d !== '') paths.push(d);
            break;
          }
        }
        // Every character takes the same room, also one the typeface does not have (it leaves a gap).
        pen += advance * size;
      }
      return paths.length === 0 ? '' : `<path fill="${fill}" d="${paths.join('')}"/>`;
    },
  };
}
