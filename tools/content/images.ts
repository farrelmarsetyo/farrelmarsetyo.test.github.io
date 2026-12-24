// Pictures from my-site/images.
//
// Farrel can upload a picture of any size. It is resized here into three
// widths and saved as .webp in a cache folder, named after a fingerprint of
// the picture so an unchanged picture is never resized twice.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import type { ImageVariant, SiteImage } from '../../src/content/types.ts';
import type { MessageList } from './messages.ts';
import { closest } from './text.ts';

/** Widths in pixels: thumbnail, card, full view. Never larger than the original. */
export const IMAGE_WIDTHS = [112, 640, 1280];

/** A file the build has to copy into the finished site. */
export interface Asset {
  /** Where the file is now. */
  from: string;
  /** Where it goes, relative to the finished site, e.g. "img/ab12-640.webp". */
  to: string;
}

interface CachedImage {
  width: number;
  height: number;
  variants: { width: number; height: number; file: string }[];
}

export interface ImageRequest {
  /** What was typed, e.g. "team.jpg". */
  name: string;
  alt: string;
  placeholderAlt: string;
  /** How a message about it starts, e.g. `the image is set to "team.jpg"`. */
  what: string;
  /** What happens while it is missing. Default: a grey placeholder is shown. */
  meanwhile?: string;
  msgs: MessageList;
  line?: number;
}

export class ImageStore {
  readonly assets: Asset[] = [];
  private readonly names: string[];
  private readonly done = new Map<string, Promise<CachedImage | null>>();

  constructor(
    private readonly imagesDir: string,
    private readonly cacheDir: string,
    private readonly base: string,
  ) {
    this.names = existsSync(imagesDir)
      ? readdirSync(imagesDir, { withFileTypes: true })
          .filter((e) => e.isFile() && !e.name.startsWith('.'))
          .map((e) => e.name)
      : [];
  }

  /** Whether a picture with exactly this name is in the images folder. */
  has(name: string): boolean {
    return this.names.includes(cleanName(name));
  }

  async get(request: ImageRequest): Promise<SiteImage> {
    const name = cleanName(request.name);
    const placeholder: SiteImage = { kind: 'placeholder', alt: request.placeholderAlt };
    const meanwhile = request.meanwhile ?? 'Showing a grey placeholder for now.';

    if (!this.names.includes(name)) {
      const guess = this.nearMiss(name);
      const elsewhere = guess ? null : this.elsewhere(name);
      if (elsewhere) {
        // Uploaded, but one folder away: the usual advice ("check the spelling") would not help.
        request.msgs.warning(
          `${request.what}, but I couldn't find images/${name}. I found ${elsewhere}, though: pictures have to be in the images folder. Upload the picture to the images folder (open images, "Add file", "Upload files") and delete the other copy. ${meanwhile}`,
          request.line,
        );
        return placeholder;
      }
      request.msgs.warning(
        `${request.what}, but I couldn't find images/${name}.` +
          (guess ? ` Did you mean "${guess}"?` : '') +
          ` Check the spelling, including capital letters and .jpg/.png, and that the picture was uploaded to the images folder. ${meanwhile}`,
        request.line,
      );
      return placeholder;
    }

    let work = this.done.get(name);
    if (!work) {
      work = this.resize(name);
      this.done.set(name, work);
    }
    const cached = await work;
    if (!cached) {
      request.msgs.warning(
        /\.hei[cf]$/i.test(name)
          ? `images/${name} is a HEIC picture, the kind iPhones save, and I can't open those. Open it on your computer, save or export it as JPG, upload the JPG to the images folder and write its name here. ${meanwhile}`
          : /\.(pdf|docx?|pptx?)$/i.test(name)
            ? `images/${name} is a document, not a picture, so it can't be shown as one. Save the picture itself as .jpg or .png and upload that; a document to link to belongs in the files folder. ${meanwhile}`
            : `images/${name} isn't a picture I can open; it may be damaged or not really a JPG or PNG. Save it again as .jpg or .png and upload it once more. ${meanwhile}`,
        request.line,
      );
      return placeholder;
    }
    const variants: ImageVariant[] = cached.variants.map((v) => ({
      width: v.width,
      height: v.height,
      url: `${this.base}img/${v.file}`,
    }));
    return { kind: 'image', variants, width: cached.width, height: cached.height, alt: request.alt };
  }

  /** The same picture, uploaded to my-site itself or to another of its folders: "files/gel-photo.jpg". */
  private elsewhere(name: string): string | null {
    const site = dirname(this.imagesDir);
    const wanted = name.toLowerCase();
    for (const folder of ['', 'files', 'pages', 'projects', 'publications', 'talks-and-awards', 'blog']) {
      const dir = join(site, folder);
      if (!existsSync(dir)) continue;
      const found = readdirSync(dir, { withFileTypes: true }).find((e) => e.isFile() && e.name.toLowerCase() === wanted);
      if (found) return folder === '' ? `${found.name} outside any folder` : `${folder}/${found.name}`;
    }
    return null;
  }

  private nearMiss(name: string): string | null {
    const sameIgnoringCase = this.names.find((n) => n.toLowerCase() === name.toLowerCase());
    if (sameIgnoringCase) return sameIgnoringCase;
    const stem = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase();
    const sameStem = this.names.find((n) => stem(n) === stem(name));
    if (sameStem) return sameStem;
    return closest(name, this.names);
  }

  private async resize(name: string): Promise<CachedImage | null> {
    const source = readFileSync(join(this.imagesDir, name));
    const hash = createHash('sha1').update(source).digest('hex').slice(0, 12);
    const recordPath = join(this.cacheDir, `${hash}.json`);

    let record: CachedImage | null = null;
    if (existsSync(recordPath)) {
      try {
        const saved = JSON.parse(readFileSync(recordPath, 'utf8')) as CachedImage;
        if (saved.variants.every((v) => existsSync(join(this.cacheDir, v.file)))) record = saved;
      } catch {
        record = null;
      }
    }

    if (!record) {
      try {
        mkdirSync(this.cacheDir, { recursive: true });
        const variants: CachedImage['variants'] = [];
        for (const target of IMAGE_WIDTHS) {
          const out = await sharp(source)
            .rotate() // respect the camera's orientation
            .resize({ width: target, withoutEnlargement: true })
            .webp({ quality: 80 })
            .toBuffer({ resolveWithObject: true });
          if (variants.some((v) => v.width === out.info.width)) continue;
          const file = `${hash}-${out.info.width}.webp`;
          writeFileSync(join(this.cacheDir, file), out.data);
          variants.push({ width: out.info.width, height: out.info.height, file });
        }
        variants.sort((a, b) => a.width - b.width);
        const largest = variants[variants.length - 1];
        record = { width: largest.width, height: largest.height, variants };
        writeFileSync(recordPath, JSON.stringify(record));
      } catch {
        return null;
      }
    }

    for (const v of record.variants) {
      this.assets.push({ from: join(this.cacheDir, v.file), to: `img/${v.file}` });
    }
    return record;
  }
}

function cleanName(name: string): string {
  return name.trim().replace(/^(?:\.?\/)?(?:my-site\/)?(?:images\/)?/, '');
}
