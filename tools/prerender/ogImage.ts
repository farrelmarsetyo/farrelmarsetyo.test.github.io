// Makes the preview pictures (1200 x 630) that link previews show: one for
// the site, one per menu section and one per item.
//
//   - Every picture is a drawn card (ogCard.ts) with the name or title on the
//     left, so that a shared link always says whose site it is.
//   - On the right an item shows its own picture, when it has one that is
//     large enough to be shown that size; everything else shows the line
//     drawing of the protein.
//
// A picture's file name ends in a few characters made from its contents
// (og/site-3fa9c2d1.png), so a changed title gets a new address and link
// previews do not keep showing the old picture.
// Finished pictures are kept in node_modules/.cache/site-og, so only a card
// whose text, colours or typeface changed is drawn again.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { fillLabel } from '../../src/content/fill.ts';
import type { SiteContent, SiteItem } from '../../src/content/types.ts';
import type { BackboneModel } from './backbone.ts';
import { PICTURE_PANEL, cardSvg } from './ogCard.ts';
import type { CardText } from './ogCard.ts';
import type { OutlineFont } from './outlineFont.ts';
import { OG_HEIGHT, OG_WIDTH } from './pageHead.ts';
import type { PageCard } from './pages.ts';

/** Change this number when the way pictures are made changes, so that kept pictures are made again. */
const RECIPE = 'og-2';

/** An item's picture narrower than this would only be a blur at the size of the card: the protein drawing is shown instead. */
export const SMALLEST_CARD_PICTURE = 400;

export interface OgPicture {
  /** The file inside the finished site: "og/site-3fa9c2d1.png". */
  file: string;
  type: 'image/png' | 'image/jpeg';
  alt: string;
  bytes: Buffer;
  /** True when it was taken from the kept pictures instead of being made now. */
  kept: boolean;
}

export interface OgOptions {
  site: SiteContent;
  /** The project folder (where src/ and node_modules/ are). */
  root: string;
  font: OutlineFont;
  /** The site's address without "https://", for the small line at the bottom of the site's card. '' when not known. */
  host: string;
  /** Where the resized copy of each content picture is on disk, by its address on the site. */
  pictureFiles: ReadonlyMap<string, string>;
  /** Where finished pictures are kept between builds. */
  cacheDir: string;
}

/** The protein that folds when the site opens: the model that ships with the site, or null when it cannot be read. */
export function defaultProtein(root: string, pdbId: string): BackboneModel | null {
  const file = resolve(root, 'src/simulation/data', `${pdbId.toUpperCase()}.json`);
  if (!existsSync(file)) return null;
  try {
    const model = JSON.parse(readFileSync(file, 'utf8')) as Partial<BackboneModel>;
    return typeof model.n === 'number' && Array.isArray(model.native) ? { n: model.n, native: model.native } : null;
  } catch {
    return null;
  }
}

/** The key of a card: two pages with the same key share one picture. */
export function cardKey(card: PageCard): string {
  return card.kind === 'site' ? 'site' : card.kind === 'section' ? `section-${card.section}` : card.slug;
}

/** What is written on the card of a page. */
export function cardText(card: PageCard, site: SiteContent, host: string): { text: CardText; title: string; item: SiteItem | null } {
  const { settings, wording } = site;
  if (card.kind === 'item') {
    const item = site.items.find((candidate) => candidate.slug === card.slug) ?? null;
    if (item) {
      const label = fillLabel(wording.content.metaLine, { type: wording.types[item.type], date: item.date.display });
      return { text: { label, title: item.title, subtitle: '', footer: settings.name }, title: item.title, item };
    }
  }
  if (card.kind === 'section') {
    const section = settings.menu.find((entry) => entry.id === card.section);
    if (section) {
      const count = site.items.filter((item) => item.section === card.section).length;
      const subtitle = fillLabel(count === 1 ? wording.content.countOne : wording.content.countMany, { count });
      return { text: { label: settings.name, title: section.name, subtitle, footer: host }, title: section.name, item: null };
    }
  }
  return { text: { label: settings.affiliation, title: settings.name, subtitle: settings.tagline, footer: host }, title: settings.name, item: null };
}

function hashOf(...parts: (string | Buffer)[]): string {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
}

async function keptOr(cacheDir: string, name: string, make: () => Promise<Buffer>): Promise<{ bytes: Buffer; kept: boolean }> {
  const file = join(cacheDir, name);
  if (existsSync(file)) {
    try {
      const bytes = readFileSync(file);
      if (bytes.length > 0) return { bytes, kept: true };
    } catch {
      // Made again below.
    }
  }
  const bytes = await make();
  try {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(file, bytes);
  } catch {
    // Keeping it is only for speed.
  }
  return { bytes, kept: false };
}

/** The picture for every card that is asked for, by cardKey(). */
export async function makeOgPictures(cards: readonly PageCard[], options: OgOptions): Promise<Map<string, OgPicture>> {
  const { site, root, font, host, pictureFiles, cacheDir } = options;
  const { settings, wording } = site;
  // The card follows the theme the site opens in ("system" opens light for most visitors).
  const colours = settings.theme === 'dark' ? settings.colours.dark : settings.colours.light;
  const protein = defaultProtein(root, settings.protein.default);
  const pictures = new Map<string, OgPicture>();

  for (const card of cards) {
    const key = cardKey(card);
    if (pictures.has(key)) continue;
    const { text, title, item } = cardText(card, site, host);
    const alt = fillLabel(wording.sharing.pictureAlt, { title, name: settings.name });

    // An item's own picture, when it has one that could be found and is large enough: it takes the right
    // half of the card, where the protein drawing is otherwise. The words on the left stay: the title, the
    // kind of item and its date, and the name of the person whose site this is.
    if (item !== null && item.image !== null && item.image.kind === 'image' && item.image.width >= SMALLEST_CARD_PICTURE) {
      const largest = item.image.variants[item.image.variants.length - 1];
      const source = largest ? pictureFiles.get(largest.url) : undefined;
      if (source !== undefined && existsSync(source)) {
        const original = readFileSync(source);
        const words = cardSvg(text, { colours, font, protein: null });
        const hash = hashOf(RECIPE, 'photo', words, original);
        const { bytes, kept } = await keptOr(cacheDir, `${hash}.jpg`, async () => {
          const left = PICTURE_PANEL.x;
          const photo = await sharp(original).resize(PICTURE_PANEL.width, PICTURE_PANEL.height, { fit: 'cover' }).flatten({ background: colours.background }).toBuffer();
          return sharp(Buffer.from(words))
            .resize(OG_WIDTH, OG_HEIGHT)
            .composite([{ input: photo, left, top: PICTURE_PANEL.y }])
            .flatten({ background: colours.background })
            // No colour thinning: the words stay sharp next to the photograph.
            .jpeg({ quality: 88, chromaSubsampling: '4:4:4', mozjpeg: true })
            .toBuffer();
        });
        pictures.set(key, { file: `og/${key}-${hash.slice(0, 8)}.jpg`, type: 'image/jpeg', alt, bytes, kept });
        continue;
      }
    }

    const svg = cardSvg(text, { colours, font, protein });
    const hash = hashOf(RECIPE, 'card', svg);
    const { bytes, kept } = await keptOr(cacheDir, `${hash}.png`, () =>
      sharp(Buffer.from(svg)).resize(OG_WIDTH, OG_HEIGHT).png({ compressionLevel: 9, palette: true, colours: 128 }).toBuffer(),
    );
    pictures.set(key, { file: `og/${key}-${hash.slice(0, 8)}.png`, type: 'image/png', alt, bytes, kept });
  }
  return pictures;
}
