import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { notFoundPage } from './tools/build/notFoundPage.ts';
import { sizeCheck } from './tools/build/sizeCheck.ts';
import { siteContent } from './tools/content/vitePlugin.ts';
import { basePathFrom } from './tools/prerender/address.ts';
import { prerender } from './tools/prerender/vitePlugin.ts';

// Build configuration. Farrel: you never need to edit this file.

// The folder the site is served under: "/" at the top of an address
// (https://name.github.io/), "/some-repo/" inside a repository's address
// (https://name.github.io/some-repo/). The publishing workflow passes what
// GitHub Pages reports in the variable SITE_BASE_PATH; on your own computer
// it is "/". Every link, picture, font and script of the site follows it.
const basePath = basePathFrom(process.env);
if (basePath.problem) console.warn(`\n${basePath.problem}\n`);

export default defineConfig({
  base: basePath.base,
  // siteContent() reads the my-site/ folder, checks it for mistakes and fills
  // in the <head> of index.html. notFoundPage() writes 404.html, which is what
  // makes a link such as /view/4HHB/ open the site on GitHub Pages.
  // prerender() then writes every page as its own HTML file, with its title,
  // description and sharing tags. sizeCheck() stops the build if the site
  // would become slow to open; its lines are the last thing in the log.
  plugins: [siteContent(), react(), notFoundPage(), prerender(), sizeCheck()],
  worker: { format: 'es' },
  build: {
    // The 3D view is one large file that is loaded after the page is readable,
    // and the molecule viewer (Mol*, about 2,900 kB before compression) is a
    // larger one that is fetched only when View mode is first opened.
    // Vite's own warning about large files would fire for them on every build;
    // the check that matters (what a visitor needs to open the site) is sizeCheck.
    chunkSizeWarningLimit: 3200,
    rollupOptions: {
      // Only the site itself is published. fold-test.html and sim-test.html are
      // developer pages: they work with "npm run dev" and are left out of the build.
      input: { main: resolve(import.meta.dirname, 'index.html') },
    },
  },
});
