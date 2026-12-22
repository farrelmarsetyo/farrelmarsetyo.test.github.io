// The typefaces "font" in settings.yml can pick, and where their files are.
//
// All three are open-licence (SIL Open Font Licence 1.1) and come from the
// @fontsource packages in node_modules, so visitors download them from this
// site and never from a font service. Only the chosen one is copied into the
// finished site: regular and bold, in the modern woff2 format.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FontId } from '../../src/content/types.ts';
import type { Asset } from './images.ts';

interface FontSubset {
  /** As in the file name: "latin" or "latin-ext". */
  name: string;
  /** The characters this file holds; a browser only fetches it when one of them is on the page. null = no limit. */
  range: string | null;
}

interface FontFamily {
  /** The name CSS uses. */
  family: string;
  /** Folder in node_modules/@fontsource. */
  folder: string;
  /** Most important last (a later rule wins when two files hold the same character). */
  subsets: FontSubset[];
}

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF';

export const FONTS: Record<FontId, FontFamily> = {
  'commit-mono': { family: 'Commit Mono', folder: 'commit-mono', subsets: [{ name: 'latin', range: null }] },
  'ibm-plex-mono': {
    family: 'IBM Plex Mono',
    folder: 'ibm-plex-mono',
    subsets: [
      { name: 'latin-ext', range: LATIN_EXT },
      { name: 'latin', range: LATIN },
    ],
  },
  'jetbrains-mono': {
    family: 'JetBrains Mono',
    folder: 'jetbrains-mono',
    subsets: [
      { name: 'latin-ext', range: LATIN_EXT },
      { name: 'latin', range: LATIN },
    ],
  },
};

/** Used when the chosen typeface is still loading, or could not be found. */
export const FALLBACK_FONTS = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';

const WEIGHTS = [400, 700] as const;

export interface SiteFont {
  /** Value of the --font variable. */
  stack: string;
  /** The @font-face rules. Empty when the files are missing. */
  css: string;
  /** Addresses of the files to fetch early (the regular weight). */
  preload: string[];
  /** Files the build copies into the finished site. */
  assets: Asset[];
  /** False when the package is not installed (run npm install). */
  found: boolean;
}

/**
 * Everything the page needs for the chosen typeface.
 * `root` is the project folder (where node_modules is), `base` the site's base path.
 */
export function siteFont(font: FontId, root: string, base: string): SiteFont {
  const chosen = FONTS[font];
  const dir = resolve(root, 'node_modules/@fontsource', chosen.folder, 'files');
  const rules: string[] = [];
  const preload: string[] = [];
  const assets: Asset[] = [];
  for (const subset of chosen.subsets) {
    for (const weight of WEIGHTS) {
      const name = `${chosen.folder}-${subset.name}-${weight}-normal.woff2`;
      const from = resolve(dir, name);
      if (!existsSync(from)) continue;
      const to = `fonts/${name}`;
      assets.push({ from, to });
      rules.push(
        `@font-face{font-family:"${chosen.family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(${base}${to}) format("woff2")${subset.range ? `;unicode-range:${subset.range}` : ''}}`,
      );
      if (weight === 400 && subset.name === 'latin') preload.push(`${base}${to}`);
    }
  }
  const found = assets.length > 0;
  return {
    stack: found ? `"${chosen.family}", ${FALLBACK_FONTS}` : FALLBACK_FONTS,
    css: rules.join('\n'),
    preload,
    assets,
    found,
  };
}
