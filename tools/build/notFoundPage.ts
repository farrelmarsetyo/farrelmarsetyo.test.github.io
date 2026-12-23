// Makes links such as /view/4HHB/ work on GitHub Pages.
//
// GitHub Pages only serves files that exist. An address without a file of its
// own (the molecule viewer with a PDB id the site has no page for, a mistyped
// address) gets the file "404.html" instead, if there is one. So the build
// writes 404.html as the site's page with nothing drawn in it yet: the site
// starts, reads the address, and shows the viewer with that entry (or its own
// "page not found" text).
//
// Two steps:
//  1. notFoundPage() (here) puts a copy of the start page next to it while
//     Vite builds, and checks afterwards that the file is there.
//  2. The prerenderer (tools/prerender/prerenderSite.ts) then gives it its own
//     title and, with undrawnPageHtml() below, the "page not found" text for
//     browsers without JavaScript. The part the site draws into stays EMPTY in
//     this one file: the address is not known until the browser asks, and
//     anything drawn beforehand would flash before the viewer appears.
//
// Without this file such a link shows GitHub's grey error page.

import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** The file a static host serves for an address it has no file for. */
export const NOT_FOUND_FILE = '404.html';

/** The element the site draws itself into, as index.html has it: empty. */
export const EMPTY_ROOT = '<div id="root"></div>';

/**
 * A page that the site draws itself, from the address, once it runs: the
 * site's page with nothing drawn in it (`shell`) stays as it is, and
 * `staticBody` (a page as HTML) is added for browsers that do not run
 * JavaScript. Such a browser shows it; every other browser skips it.
 * 404.html is made this way (with the "page not found" page), and so are the
 * molecule viewer's pages (with the start page).
 * Returns null when `shell` is not the site's page.
 */
export function undrawnPageHtml(shell: string, staticBody: string): string | null {
  if (!shell.includes(EMPTY_ROOT)) return null;
  // The page may hold a <noscript> of its own (the sentence in place of the protein, ProteinStage.tsx).
  // One <noscript> cannot sit inside another: a browser that runs JavaScript ends the outer one at the
  // first </noscript> it meets and would draw the rest of the page as a stray second copy. Here the whole
  // page is already for browsers without JavaScript, so the inner tags go and what they held stays.
  const body = staticBody.replace(/<\/?noscript\b[^>]*>/gi, '');
  return shell.replace(EMPTY_ROOT, () => `${EMPTY_ROOT}\n    <noscript>${body}</noscript>`);
}

export interface BuiltFile {
  type: string;
  source?: string | Uint8Array;
}

/**
 * The text of the start page among the files a build is about to write, or
 * null when it is not there (or is empty).
 */
export function startPageSource(bundle: Readonly<Record<string, BuiltFile>>, start = 'index.html'): string | null {
  const page = bundle[start];
  if (!page || page.type !== 'asset' || page.source === undefined) return null;
  const text = typeof page.source === 'string' ? page.source : new TextDecoder().decode(page.source);
  return text.trim() === '' ? null : text;
}

/** What to tell the person who ran the build when 404.html could not be made or is missing afterwards. */
export function notFoundPageProblem(what: 'no-start-page' | 'not-written', folder = 'dist'): string {
  const consequence =
    'Without it, links to the molecule viewer such as /view/1UBQ/ show an error page on GitHub Pages instead of the site.';
  if (what === 'no-start-page') {
    return `THE BUILD STOPPED: I could not find the site's start page (index.html) among the files being built, so I could not write ${NOT_FOUND_FILE}. ${consequence}\nThis is not caused by anything in my-site/. It is a programming problem in the build (tools/build/notFoundPage.ts).`;
  }
  return `THE BUILD STOPPED: the file ${folder}/${NOT_FOUND_FILE} is missing or empty after the build. ${consequence}\nThis is not caused by anything in my-site/. It is a programming problem in the build (tools/build/notFoundPage.ts).`;
}

/** Is there a 404.html with something in it in this folder? */
export function hasNotFoundPage(folder: string): boolean {
  const file = join(folder, NOT_FOUND_FILE);
  return existsSync(file) && statSync(file).size > 0;
}

/** The Vite plugin: writes 404.html next to index.html, and checks afterwards that it is there. */
export function notFoundPage(start = 'index.html'): Plugin {
  return {
    name: 'not-found-page',
    apply: 'build',
    // After Vite has put the finished index.html among the files.
    enforce: 'post',
    generateBundle(_options, bundle) {
      const source = startPageSource(bundle as unknown as Record<string, BuiltFile>, start);
      if (source === null) this.error(notFoundPageProblem('no-start-page'));
      this.emitFile({ type: 'asset', fileName: NOT_FOUND_FILE, source });
    },
    writeBundle(options) {
      const folder = options.dir ?? 'dist';
      if (!hasNotFoundPage(folder)) this.error(notFoundPageProblem('not-written', folder));
    },
  };
}
