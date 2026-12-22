// Makes links such as /view/1UBQ/ work on GitHub Pages.
//
// GitHub Pages only serves files that exist. An address without a file of its
// own (the molecule viewer's /view/<any PDB id>/, a mistyped address) gets the
// file "404.html" instead, if there is one. So the build writes 404.html as a
// copy of the site's start page: the site starts, reads the address, and shows
// the viewer with that entry (or its own "page not found" text).
//
// Without this file such a link shows GitHub's grey error page.

import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** The file a static host serves for an address it has no file for. */
export const NOT_FOUND_FILE = '404.html';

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
