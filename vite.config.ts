import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Build configuration. Farrel: you never need to edit this file.
export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        simTest: resolve(__dirname, 'sim-test.html'),
      },
    },
  },
});
