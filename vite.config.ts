import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { sizeCheck } from './tools/build/sizeCheck.ts';
import { siteContent } from './tools/content/vitePlugin.ts';

// Build configuration. Farrel: you never need to edit this file.
export default defineConfig({
  // siteContent() reads the my-site/ folder, checks it for mistakes and fills
  // in the <head> of index.html. sizeCheck() stops the build if the site would
  // become slow to open.
  plugins: [siteContent(), react(), sizeCheck()],
  worker: { format: 'es' },
  build: {
    // The 3D view is one large file that is loaded after the page is readable.
    // Vite's own warning about large files would fire for it on every build;
    // the check that matters (what a visitor needs to open the site) is sizeCheck.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // Only the site itself is published. fold-test.html and sim-test.html are
      // developer pages: they work with "npm run dev" and are left out of the build.
      input: { main: resolve(import.meta.dirname, 'index.html') },
    },
  },
});
