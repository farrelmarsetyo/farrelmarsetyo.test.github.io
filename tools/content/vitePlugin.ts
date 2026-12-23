// Connects the content loader to the build.
//
// The app imports the content like this:
//     import site from 'virtual:site-content';
//
// While developing (npm run dev): the content is reloaded whenever a file in
// my-site/ changes. A mistake in the content never stops the dev server: the
// last version that worked stays on screen and the report is printed.
//
// When building (npm run build): the report is printed. If it contains a
// mistake, the build stops with the report and exit code 1, without a stack
// trace. Resized pictures go to dist/img/, my-site/files/* to dist/files/,
// the chosen typeface to dist/fonts/.
//
// It also fills in the <head> of index.html (title, description, colours,
// widths, typeface: see head.ts) wherever the page says <!--site:head-->.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import type { SiteContent } from '../../src/content/types.ts';
import { siteFont } from './fonts.ts';
import type { SiteFont } from './fonts.ts';
import { HEAD_MARKER, siteHead } from './head.ts';
import { iconAsset } from './icon.ts';
import type { Asset, LoadResult } from './loadSite.ts';
import { loadSite } from './loadSite.ts';
import { countMessages, formatReport, printReport } from './report.ts';

const VIRTUAL_ID = 'virtual:site-content';
const RESOLVED_ID = '\0virtual:site-content';

const MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

export interface SiteContentPluginOptions {
  /** The content folder. Default: my-site, next to vite.config.ts. */
  dir?: string;
}

export function siteContent(options: SiteContentPluginOptions = {}): Plugin {
  let config: ResolvedConfig;
  let dir = '';
  let base = '/';
  let lastGood: SiteContent | null = null;
  let assets: Asset[] = [];
  let loading: Promise<void> | null = null;
  let warnedAboutFont = false;

  /** The files and rules of the typeface chosen in settings.yml. */
  const font = (site: SiteContent): SiteFont => {
    const found = siteFont(site.settings.font, config.root, base);
    if (!found.found && !warnedAboutFont) {
      warnedAboutFont = true;
      config.logger.warn(
        `The typeface "${site.settings.font}" is not installed, so the site uses the device's own monospace typeface. Run "npm install" to fix this.`,
      );
    }
    return found;
  };

  /** The picture of the browser tab's icon, drawn in the site's accent colour (icon.ts). */
  const icon = (site: SiteContent): Promise<Asset> => iconAsset(site.settings, resolve(config.root, 'node_modules/.cache/site-images'));

  const load = async (): Promise<LoadResult> =>
    loadSite(dir, { base, cacheDir: resolve(config.root, 'node_modules/.cache/site-images'), publishedAddress: process.env.SITE_ADDRESS });

  /** Loads the content for the dev server. Never throws. */
  const refresh = async (server?: ViteDevServer): Promise<void> => {
    let result: LoadResult;
    try {
      result = await load();
    } catch (error) {
      // Not a content mistake but a fault in the loader itself.
      config.logger.error(
        `The content loader stopped unexpectedly: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    const errors = countMessages(result.messages).error;
    // Under the test runner the report is only printed when something is wrong.
    if (errors > 0 || !process.env.VITEST) {
      printReport(result.messages, result.site, dir, process.env, (text) =>
        config.logger.info(`\n${text}\n`),
      );
    }
    if (errors === 0 || lastGood === null) {
      lastGood = result.site;
      assets = [...result.assets, await icon(result.site)];
    }
    if (!server) return;
    const module = server.moduleGraph.getModuleById(RESOLVED_ID);
    if (module) server.moduleGraph.invalidateModule(module);
    if (errors > 0) {
      server.ws.send({
        type: 'error',
        err: {
          message: `The site keeps showing the last version that worked.\n\n${formatReport(result.messages.filter((m) => m.level === 'error'))}`,
          stack: '',
        },
      });
    } else {
      server.ws.send({ type: 'full-reload' });
    }
  };

  return {
    name: 'site-content',

    configResolved(resolved) {
      config = resolved;
      // SITE_CONTENT_DIR points the build at another content folder (used to try the site with test content).
      dir = resolve(resolved.root, options.dir ?? process.env.SITE_CONTENT_DIR ?? 'my-site');
      base = resolved.base.endsWith('/') ? resolved.base : `${resolved.base}/`;
    },

    async buildStart() {
      if (config.command === 'serve') {
        await refresh();
        return;
      }
      const result = await load();
      printReport(result.messages, result.site, dir);
      if (countMessages(result.messages).error > 0) {
        // The report above is the whole message: no stack trace for a content mistake.
        process.exit(1);
      }
      lastGood = result.site;
      assets = [...result.assets, await icon(result.site)];
    },

    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined;
    },

    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      return `export default ${JSON.stringify(lastGood)};`;
    },

    generateBundle() {
      const fonts = lastGood ? font(lastGood).assets : [];
      for (const asset of [...assets, ...fonts]) {
        this.emitFile({ type: 'asset', fileName: asset.to, source: readFileSync(asset.from) });
      }
    },

    transformIndexHtml: {
      // After Vite's own work on the page, so the generated tags are written exactly as head.ts made them.
      order: 'post',
      handler(html) {
        // Only the site's own page asks for this; the developer test pages do not.
        if (!lastGood || !html.includes(HEAD_MARKER)) return html;
        return html.replace(HEAD_MARKER, siteHead(lastGood, font(lastGood), base));
      },
    },

    configureServer(server) {
      server.watcher.add(dir);
      let timer: ReturnType<typeof setTimeout> | null = null;
      const onChange = (path: string) => {
        if (!resolve(path).startsWith(dir + sep)) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          loading = (loading ?? Promise.resolve()).then(() => refresh(server));
        }, 80);
      };
      server.watcher.on('add', onChange);
      server.watcher.on('change', onChange);
      server.watcher.on('unlink', onChange);

      // Resized pictures and my-site/files/* are served straight from disk.
      server.middlewares.use((req, res, next) => {
        const url = decodeURI((req.url ?? '').split('?')[0]);
        if (!url.startsWith(base)) return next();
        const path = url.slice(base.length);
        const asset = assets.find((a) => a.to === path) ?? (lastGood ? font(lastGood).assets.find((a) => a.to === path) : undefined);
        const file = asset
          ? asset.from
          : path.startsWith('files/') && !path.includes('..')
            ? join(dir, path)
            : null;
        if (!file || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
  };
}

export default siteContent;
