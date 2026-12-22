import { defineConfig } from 'vitest/config';
import { siteContent } from './tools/content/vitePlugin.ts';

export default defineConfig({
  // The same content the site is built from (my-site/), so tests can import src/content.
  plugins: [siteContent()],
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tools/**/*.test.ts'],
    testTimeout: 180_000,
    pool: 'threads',
  },
});
