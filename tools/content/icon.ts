// The small icon of the browser tab (and of a bookmark, or a phone's home
// screen): a short chain of beads, one bead per residue like the protein in
// the middle of the site, on a square in the accent colour.
//
// Nothing to edit for Farrel: the colours are "accent" and "background" of
// colours-light in my-site/settings.yml. Change the accent and the icon
// follows.
//
// Two forms are written, because browsers differ in what they take:
//   - an SVG drawing, written straight into the page's <head>;
//   - a PNG picture of the same drawing (a file in the finished site), for
//     Safari and for a phone's home screen.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { SiteSettings } from '../../src/content/types.ts';
import type { Asset } from './images.ts';

type IconSettings = Pick<SiteSettings, 'colours'>;

/** Where the beads sit, in a drawing 32 units wide and high. */
const BEADS: readonly (readonly [number, number])[] = [
  [7, 21.5],
  [11.5, 11],
  [16.5, 19.5],
  [21, 10.5],
  [25, 21],
];

/** The drawing as SVG text. */
export function iconSvg(settings: IconSettings): string {
  const { accent, background } = settings.colours.light;
  const line = BEADS.map(([x, y]) => `${x},${y}`).join(' ');
  const beads = BEADS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.7"/>`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="6" fill="${accent}"/>` +
    `<polyline points="${line}" fill="none" stroke="${background}" stroke-width="1.8" stroke-linejoin="round"/>` +
    `<g fill="${background}">${beads}</g>` +
    `</svg>`
  );
}

/** The name of the PNG file. It carries the two colours, so a browser fetches a new one when they change. */
export function iconFileName(settings: IconSettings): string {
  const { accent, background } = settings.colours.light;
  return `icon-${accent.replace('#', '')}-${background.replace('#', '')}.png`;
}

/** The side of the PNG in pixels: what a phone's home screen asks for. */
export const ICON_PNG_SIZE = 180;

/** The <link> tags for the page's <head>. `base` is the site's base path, e.g. "/". */
export function iconTags(settings: IconSettings, base: string): string[] {
  const svg = iconSvg(settings).replace(/#/g, '%23').replace(/"/g, "'").replace(/</g, '%3C').replace(/>/g, '%3E');
  const png = `${base}${iconFileName(settings)}`;
  return [
    `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${svg}" />`,
    `<link rel="icon" type="image/png" sizes="${ICON_PNG_SIZE}x${ICON_PNG_SIZE}" href="${png}" />`,
    `<link rel="apple-touch-icon" href="${png}" />`,
  ];
}

/** Draws the PNG into the cache folder (once per pair of colours) and says where it goes in the finished site. */
export async function iconAsset(settings: IconSettings, cacheDir: string): Promise<Asset> {
  const name = iconFileName(settings);
  const from = join(cacheDir, name);
  if (!existsSync(from)) {
    mkdirSync(cacheDir, { recursive: true });
    const png = await sharp(Buffer.from(iconSvg(settings)), { density: 72 * (ICON_PNG_SIZE / 32) })
      .resize(ICON_PNG_SIZE, ICON_PNG_SIZE)
      .png()
      .toBuffer();
    writeFileSync(from, png);
  }
  return { from, to: name };
}
