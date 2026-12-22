import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { notFoundPage } from './tools/build/notFoundPage.ts';
import { sizeCheck } from './tools/build/sizeCheck.ts';
import { siteContent } from './tools/content/vitePlugin.ts';

// Build configuration. Farrel: you never need to edit this file.
export default defineConfig({
  // siteContent() reads the my-site/ folder, checks it for mistakes and fills
  // in the <head> of index.html. sizeCheck() stops the build if the site would
  // become slow to open. notFoundPage() writes 404.html (a copy of the start
  // page), which is what makes a link such as /view/1UBQ/ open the site on
  // GitHub Pages.
  plugins: [siteContent(), react(), notFoundPage(), sizeCheck()],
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
