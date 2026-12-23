// Connects the prerenderer to the build: once Vite has written the site into
// dist/, every page is written as its own HTML file (prerenderSite.ts).
//
// It runs only for "npm run build". While developing (npm run dev) the pages
// are drawn in the browser as before.

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { loadSite } from '../content/loadSite.ts';
import { PrerenderProblem, prerenderReport, prerenderSite } from './prerenderSite.ts';

export interface PrerenderPluginOptions {
  /** The content folder. Default: my-site, next to vite.config.ts (or what SITE_CONTENT_DIR says, as for the content loader). */
  dir?: string;
}

export function prerender(options: PrerenderPluginOptions = {}): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'prerender-pages',
    apply: 'build',
    enforce: 'post',

    configResolved(resolved) {
      config = resolved;
    },

    // After the files are on disk and before the size check, which stays the last thing in the log.
    async writeBundle(output) {
      if (config.build.ssr) return;
      const outDir = output.dir ?? resolve(config.root, config.build.outDir);
      const base = config.base.endsWith('/') ? config.base : `${config.base}/`;
      const dir = resolve(config.root, options.dir ?? process.env.SITE_CONTENT_DIR ?? 'my-site');
      try {
        // The same content the site was just built from. Its mistakes and TODOs were reported when the build started.
        const { site, assets } = await loadSite(dir, { base, cacheDir: resolve(config.root, 'node_modules/.cache/site-images') });
        const result = await prerenderSite({ root: config.root, base, outDir, site, assets });
        const report = prerenderReport(result);
        console.log(`\n${report}`);
        // For whoever works on the build: SITE_BUILD_TIMINGS=1 npm run build
        if (process.env.SITE_BUILD_TIMINGS) {
          const { load, render, pictures, write } = result.timings;
          const ms = (value: number): string => `${Math.round(value)} ms`;
          console.log(
            `Prerender timings: loading the site's code ${ms(load)}, drawing ${result.pages.length} pages ${ms(render)}, preview pictures ${ms(pictures)} (${result.pictures.made} made, ${result.pictures.kept} kept), writing ${result.files.length} files ${ms(write)}.`,
          );
        }
        if (process.env.GITHUB_ACTIONS && process.env.GITHUB_STEP_SUMMARY) {
          try {
            appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Pages and link previews\n\n${report.split('\n').join('\n\n')}\n`);
          } catch {
            // The summary page is a convenience; the lines above are already printed.
          }
        }
      } catch (error) {
        // No stack trace: these lines are the whole message.
        const text = error instanceof PrerenderProblem ? error.message : new PrerenderProblem(error instanceof Error ? error.message : String(error)).message;
        console.error(`\n${text}\n`);
        process.exit(1);
      }
    },
  };
}

export default prerender;
