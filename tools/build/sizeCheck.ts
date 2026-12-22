// Keeps the site fast to open: stops the build when the JavaScript a visitor
// needs before the page works grows past the limit.
//
// "Initial JavaScript" is the start file of index.html plus every file it
// imports straight away. Files that are fetched later (the 3D view, the
// molecule viewer, the protein models, the simulation worker) are not counted.

import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

/** 200 KB, compressed (gzip). The rule is in CLAUDE.md. */
export const INITIAL_JS_LIMIT_BYTES = 200 * 1024;

export interface ChunkInfo {
  fileName: string;
  code: string;
  /** Files this one needs straight away. */
  imports: readonly string[];
  isEntry: boolean;
  /** The source file an entry was built from, if any. */
  facadeModuleId?: string | null;
  /** The source files that went into this file, with the code each one contributed. */
  modules?: Readonly<Record<string, { code?: string | null }>>;
}

export interface InitialJs {
  files: { fileName: string; gzipBytes: number }[];
  totalGzipBytes: number;
  /**
   * How much of the total is the content of my-site/ (every item's text is
   * part of the start file), compressed on its own. Undefined when it could
   * not be told apart.
   */
  contentGzipBytes?: number;
}

/** The module that holds everything read from my-site/ (tools/content/vitePlugin.ts). */
export const CONTENT_MODULE = 'virtual:site-content';

/** The start file and everything it imports straight away, with compressed sizes. */
export function measureInitialJs(chunks: readonly ChunkInfo[], isStart: (chunk: ChunkInfo) => boolean): InitialJs | null {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const start = chunks.filter((chunk) => chunk.isEntry && isStart(chunk));
  if (start.length === 0) return null;
  const seen = new Set<string>();
  const queue = start.map((chunk) => chunk.fileName);
  while (queue.length > 0) {
    const name = queue.pop() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const next of byName.get(name)?.imports ?? []) if (byName.has(next)) queue.push(next);
  }
  const files = [...seen]
    .map((fileName) => ({ fileName, gzipBytes: gzipSync(byName.get(fileName)?.code ?? '', { level: 9 }).length }))
    .sort((a, b) => b.gzipBytes - a.gzipBytes);
  let content: string | null = null;
  for (const fileName of seen) {
    for (const [id, module] of Object.entries(byName.get(fileName)?.modules ?? {})) {
      if (id.includes(CONTENT_MODULE) && typeof module.code === 'string') content = (content ?? '') + module.code;
    }
  }
  const measured: InitialJs = { files, totalGzipBytes: files.reduce((sum, file) => sum + file.gzipBytes, 0) };
  if (content !== null) measured.contentGzipBytes = gzipSync(content, { level: 9 }).length;
  return measured;
}

export function kilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** The lines printed after a build. */
export function sizeReport(measured: InitialJs, limit = INITIAL_JS_LIMIT_BYTES): { ok: boolean; text: string } {
  const ok = measured.totalGzipBytes <= limit;
  const list = measured.files.map((file) => `  ${kilobytes(file.gzipBytes).padStart(9)}  ${file.fileName}`).join('\n');
  const content = measured.contentGzipBytes;
  // Compressed on its own the content is a little larger than its share of the whole, so "about".
  const share =
    content === undefined
      ? ''
      : ` About ${kilobytes(content)} of it is the text of my-site/ (every item and page is loaded when the site opens); the rest is the programme.`;
  const head = `JavaScript needed to open the site: ${kilobytes(measured.totalGzipBytes)} compressed (the limit is ${kilobytes(limit)}).${share} The 3D view loads afterwards and is not counted.`;
  if (ok) return { ok, text: `${head}\n${list}` };
  const over = `THE BUILD STOPPED: the site would open too slowly. The JavaScript needed to open it is ${kilobytes(measured.totalGzipBytes - limit)} over the limit.`;
  // Which of the two grew? Without the content the programme either fits under the limit or it does not.
  const contentTipsIt = content !== undefined && measured.totalGzipBytes - content <= limit && content >= limit / 4;
  const why = contentTipsIt
    ? 'The programme alone would fit: it is the amount of text in my-site/ that has grown past what can be loaded in one go.\n' +
      'Nothing is wrong with what was written. How to fix it: this needs a programming change (load the text of an item only when that item is opened). ' +
      'Until then, the site builds again when the longest items are shortened or some are taken out.'
    : content === undefined
      ? 'This is most likely a programming change: something large is now loaded at the start. (I could not tell how much of it is the text of my-site/.)\n' +
        'How to fix it: load the new code only when it is needed (a lazy import, like the 3D view), or remove the new dependency.'
      : 'The text of my-site/ is not what makes it too large. It is a programming change: something large is now loaded at the start.\n' +
        'How to fix it: load the new code only when it is needed (a lazy import, like the 3D view), or remove the new dependency.';
  return { ok, text: `${head}\n${list}\n\n${over}\n${why}` };
}

/** The Vite plugin. `start` is the page whose start file is measured. */
export function sizeCheck(start = 'index.html'): Plugin {
  let report: { ok: boolean; text: string } | null = null;
  return {
    name: 'initial-js-size-check',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks: ChunkInfo[] = [];
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') chunks.push(output);
      }
      const measured = measureInitialJs(chunks, (chunk) => (chunk.facadeModuleId ?? '').replace(/\\/g, '/').endsWith(`/${start}`));
      if (!measured) {
        this.warn(`Could not find the start file of ${start}, so the size of the site's JavaScript was not checked.`);
        return;
      }
      report = sizeReport(measured);
    },
    closeBundle() {
      if (!report) return;
      // The last thing in the log. No stack trace: these lines are the whole message.
      console.log(`\n${report.text}\n`);
      if (!report.ok) process.exit(1);
    },
  };
}
