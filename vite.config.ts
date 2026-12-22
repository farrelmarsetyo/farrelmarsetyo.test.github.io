import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { siteContent } from './tools/content/vitePlugin';

// Build configuration. Farrel: you never need to edit this file.
export default defineConfig({
  // siteContent() reads the my-site/ folder and checks it for mistakes.
  plugins: [siteContent(), react()],
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        simTest: resolve(__dirname, 'sim-test.html'),
        foldTest: resolve(__dirname, 'fold-test.html'),
      },
    },
  },
});
