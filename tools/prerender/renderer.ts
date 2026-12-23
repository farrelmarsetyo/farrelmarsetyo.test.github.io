// Loads the site's own code (src/App.tsx and everything it shows) inside the
// build, so that every page can be written as HTML.
//
// It uses Vite's own module loader: the same source files, the same content
// from my-site/ and the same base path as the browser gets. Only what a page
// needs to draw itself is loaded; the 3D view and the molecule viewer are
// fetched by the browser later and are never touched here.

import { resolve } from 'node:path';
import { createServer } from 'vite';
import type { Plugin } from 'vite';
import type { SiteContent } from '../../src/content/types.ts';
import type { Routes } from '../../src/routing/routes.ts';

const CONTENT_ID = 'virtual:site-content';
const RESOLVED_CONTENT_ID = '\0virtual:site-content';
const ENTRY = '/tools/prerender/entry.tsx';

export interface PageRenderer {
  /** The site's table of addresses, built from the content and the base path. */
  routes: Routes;
  /** The HTML of the page at this address (without the base path). */
  render(initialPath: string): string;
  close(): Promise<void>;
}

/** Hands the content that was already read to the site's code (the app imports it as 'virtual:site-content'). */
function contentModule(site: SiteContent): Plugin {
  return {
    name: 'prerender-site-content',
    resolveId: (id) => (id === CONTENT_ID ? RESOLVED_CONTENT_ID : undefined),
    load: (id) => (id === RESOLVED_CONTENT_ID ? `export default ${JSON.stringify(site)};` : undefined),
  };
}

export interface RendererOptions {
  /** The project folder. */
  root: string;
  /** "/" or "/some-repo/". */
  base: string;
  site: SiteContent;
}

export async function openRenderer({ root, base, site }: RendererOptions): Promise<PageRenderer> {
  const server = await createServer({
    configFile: false,
    root,
    base,
    mode: 'production',
    logLevel: 'error',
    appType: 'custom',
    // Its own folder for the loader's notes, so a running "npm run dev" is not disturbed.
    cacheDir: resolve(root, 'node_modules/.cache/prerender'),
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [contentModule(site)],
  });
  try {
    const entry = (await server.ssrLoadModule(ENTRY)) as { render?: unknown; routes?: unknown };
    if (typeof entry.render !== 'function' || typeof entry.routes !== 'object' || entry.routes === null) {
      throw new Error(`${ENTRY} does not offer "render" and "routes".`);
    }
    const render = entry.render as (initialPath: string) => string;
    return { routes: entry.routes as Routes, render, close: () => server.close() };
  } catch (error) {
    await server.close();
    throw error;
  }
}
