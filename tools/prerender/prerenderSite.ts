// Writes every page of the site as its own HTML file, with its own title,
// description and sharing tags, after Vite has built the site.
//
// Why: a visitor (and a search engine, and WhatsApp when a link is pasted)
// gets the name, the menu and the text of a page straight away, before any
// JavaScript has run. The browser then attaches the live site to that HTML.
//
// What it writes into the finished site (dist/):
//   index.html, igem/index.html, igem/igem-2025/index.html, about/index.html ...
//                              one file per page (the list: pages.ts)
//   view/1UBQ/index.html ...   the molecule viewer's pages, and
//   404.html                   for every other address: these are written with their own title and
//                              description but nothing drawn in them (see tools/build/notFoundPage.ts)
//   og/*.png                   the preview pictures (ogImage.ts)
//   sitemap.xml, robots.txt    for search engines, when the site's address is known
//   .nojekyll                  tells GitHub Pages to publish the files exactly as they are
//
// Nothing here reads text from anywhere but my-site/ (through the content
// loader), so what says TODO stays off these pages too.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { SiteContent } from '../../src/content/types.ts';
import { EMPTY_ROOT, undrawnPageHtml } from '../build/notFoundPage.ts';
import { replacePageHead } from '../content/head.ts';
import type { Asset } from '../content/images.ts';
import { decideAddress, fileUrl } from './address.ts';
import type { SiteAddress } from './address.ts';
import { cardKey, makeOgPictures } from './ogImage.ts';
import type { OgPicture } from './ogImage.ts';
import { outlineFont } from './outlineFont.ts';
import { pageHead, robotsTxt, sitemapXml } from './pageHead.ts';
import type { PagePicture } from './pageHead.ts';
import { listPages } from './pages.ts';
import type { PrerenderPage } from './pages.ts';
import { personJsonLd } from './person.ts';
import { openRenderer } from './renderer.ts';
import type { PageRenderer } from './renderer.ts';

export interface PrerenderOptions {
  /** The project folder (where src/, my-site/ and node_modules/ are). */
  root: string;
  /** "/" or "/some-repo/". */
  base: string;
  /** The folder Vite has just written the site into. */
  outDir: string;
  /** The content, as the content loader read it for this build. */
  site: SiteContent;
  /** The files the content loader resized (pictures), to find an item's picture on disk. */
  assets: readonly Asset[];
  env?: Readonly<Record<string, string | undefined>>;
}

export interface PrerenderResult {
  pages: PrerenderPage[];
  address: SiteAddress;
  /** Every file that was written, relative to outDir. */
  files: string[];
  pictures: { made: number; kept: number };
  /** Plain sentences for the build report. */
  notes: string[];
  /** How long each part took, in milliseconds. */
  timings: { load: number; render: number; pictures: number; write: number };
}

/** A fault in the build itself (not in my-site/): said in plain words, with the file to look at. */
export class PrerenderProblem extends Error {
  constructor(what: string) {
    super(`THE BUILD STOPPED: ${what}\nThis is not caused by anything in my-site/. It is a programming problem in the build (tools/prerender/).`);
    this.name = 'PrerenderProblem';
  }
}

/** Puts a page's HTML into the built start page. Throws PrerenderProblem when the start page is not what is expected. */
export function pageHtml(template: string, headTags: string, body: string): string {
  const withHead = replacePageHead(template, headTags);
  if (withHead === null) throw new PrerenderProblem('the built index.html has no place for a page\'s title and description (the markers written by tools/content/head.ts are missing).');
  if (!withHead.includes(EMPTY_ROOT)) throw new PrerenderProblem(`the built index.html has no empty ${EMPTY_ROOT} to put a page into.`);
  // A function as the replacement: "$" in a page's text must stay a "$".
  return withHead.replace(EMPTY_ROOT, () => `<div id="root">${body}</div>`);
}

function write(outDir: string, file: string, data: string | Buffer, files: string[]): void {
  const target = join(outDir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  files.push(file);
}

export async function prerenderSite(options: PrerenderOptions): Promise<PrerenderResult> {
  const { root, base, outDir, site, assets } = options;
  const env = options.env ?? process.env;
  const started = performance.now();
  const files: string[] = [];

  const templateFile = join(outDir, 'index.html');
  if (!existsSync(templateFile)) throw new PrerenderProblem(`there is no index.html in ${outDir} to start from.`);
  const template = readFileSync(templateFile, 'utf8');

  const address = decideAddress(site.settings.siteAddress, env);

  // 1. Every page as HTML.
  let renderer: PageRenderer;
  try {
    renderer = await openRenderer({ root, base, site });
  } catch (error) {
    throw new PrerenderProblem(`the site's code could not be loaded to draw the pages (${error instanceof Error ? error.message : String(error)}).`);
  }
  const loaded = performance.now();
  let pages: PrerenderPage[];
  const bodies = new Map<string, string>();
  try {
    pages = listPages(site, renderer.routes);
    for (const page of pages) {
      if (!bodies.has(page.renderPath)) bodies.set(page.renderPath, renderer.render(page.renderPath));
    }
  } catch (error) {
    throw new PrerenderProblem(`a page could not be drawn as HTML (${error instanceof Error ? error.message : String(error)}).`);
  } finally {
    await renderer.close();
  }
  const rendered = performance.now();

  // 2. The preview pictures.
  const host = address.address === null ? '' : address.address.replace(/^https?:\/\//i, '');
  const pictureFiles = new Map(assets.map((asset) => [`${base}${asset.to}`, asset.from]));
  let pictures = new Map<string, OgPicture>();
  const notes = [...address.notes];
  try {
    pictures = await makeOgPictures(
      pages.map((page) => page.card),
      { site, root, font: outlineFont(site.settings.font, root), host, pictureFiles, cacheDir: resolve(root, 'node_modules/.cache/site-og') },
    );
  } catch (error) {
    // A page without a preview picture is still a page: say so and go on.
    notes.push(`The preview pictures for link previews could not be made (${error instanceof Error ? error.message : String(error)}), so links to the site are shown without a picture. The site itself is not affected.`);
  }
  for (const picture of pictures.values()) write(outDir, picture.file, picture.bytes, files);
  const drawn = performance.now();

  // 3. The files.
  for (const page of pages) {
    const made = pictures.get(cardKey(page.card));
    const picture: PagePicture | null =
      address.address === null || made === undefined ? null : { url: fileUrl(address.address, base, `${base}${made.file}`), type: made.type, alt: made.alt };
    const jsonLd = page.aboutPerson ? personJsonLd(site, { address: address.address, base }, page.kind === 'home' ? 'home' : 'about') : null;
    const head = pageHead(page, { siteName: site.settings.name, address: address.address, picture, jsonLd });
    const body = bodies.get(page.renderPath) ?? '';
    if (page.drawn) {
      write(outDir, page.file, pageHtml(template, head, body), files);
    } else {
      const shell = replacePageHead(template, head);
      const html = shell === null ? null : undrawnPageHtml(shell, body);
      if (html === null) throw new PrerenderProblem(`${page.file} could not be made from the built index.html.`);
      write(outDir, page.file, html, files);
    }
  }
  if (address.address !== null) {
    write(outDir, 'sitemap.xml', sitemapXml(pages, address.address), files);
    const robots = robotsTxt(address.address);
    if (robots !== null) write(outDir, 'robots.txt', robots, files);
    else notes.push(`No robots.txt was written: search engines only read that file at the top of a domain, and this site lives in a folder (${address.address}). Search engines find the pages through their links all the same; sitemap.xml is there for anyone who wants to hand it to them.`);
  }
  write(outDir, '.nojekyll', '', files);
  const written = performance.now();

  const made = [...pictures.values()].filter((picture) => !picture.kept).length;
  return {
    pages,
    address,
    files,
    pictures: { made, kept: pictures.size - made },
    notes,
    timings: { load: loaded - started, render: rendered - loaded, pictures: drawn - rendered, write: written - drawn },
  };
}

/** The lines printed after the pages are written (and added to the summary page of a GitHub build). */
export function prerenderReport(result: PrerenderResult): string {
  const count = (kind: PrerenderPage['kind']): number => result.pages.filter((page) => page.kind === kind).length;
  const content = count('home') + count('section') + count('item') + count('page');
  const lines = [
    `Pages written as HTML: ${content} of the site, ${count('view')} for the molecule viewer, and 404.html for every other address.`,
    result.address.address === null
      ? ''
      : `The site's address: ${result.address.address}/ (${result.address.from === 'settings' ? 'from "site-address" in settings.yml' : 'as GitHub reports it'}).`,
    ...result.notes,
  ];
  return lines.filter((line) => line !== '').join('\n');
}
