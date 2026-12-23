// The whole prerender step, end to end, on the real my-site/: the files it
// writes into a finished site, under a repository's address and at the top of
// a domain. Nothing here depends on what Farrel has written.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { EMPTY_ROOT } from '../build/notFoundPage.ts';
import { siteFont } from '../content/fonts.ts';
import { HEAD_MARKER, siteHead } from '../content/head.ts';
import { loadSite } from '../content/loadSite.ts';
import { ADDRESS_VARIABLE, WITHOUT_ADDRESS } from './address.ts';
import { prerenderReport, prerenderSite } from './prerenderSite.ts';
import type { PrerenderResult } from './prerenderSite.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const ADDRESS = 'https://example-name.github.io/some-repo';

/** What Vite leaves in dist/index.html: the shared head and an empty root. */
async function builtSite(base: string, env: Record<string, string>): Promise<{ outDir: string; result: PrerenderResult; read: (file: string) => string }> {
  const { site, assets, messages } = await loadSite(resolve(ROOT, 'my-site'), { base, cacheDir: resolve(ROOT, 'node_modules/.cache/site-images') });
  expect(messages.filter((message) => message.level === 'error')).toEqual([]);
  const outDir = mkdtempSync(join(tmpdir(), 'prerender-'));
  const start = `<!doctype html>\n<html lang="en">\n  <head>\n    ${HEAD_MARKER}\n    <script type="module" src="${base}assets/main.js"></script>\n  </head>\n  <body>\n    ${EMPTY_ROOT}\n  </body>\n</html>\n`;
  // The address in settings.yml would win over the workflow's: these tests are about the workflow's.
  const forTest = { ...site, settings: { ...site.settings, siteAddress: null } };
  writeFileSync(join(outDir, 'index.html'), start.replace(HEAD_MARKER, siteHead(forTest, siteFont(site.settings.font, ROOT, base), base)));
  const result = await prerenderSite({ root: ROOT, base, outDir, site: forTest, assets, env });
  return { outDir, result, read: (file) => readFileSync(join(outDir, file), 'utf8') };
}

describe('the finished site under https://name.github.io/some-repo/', () => {
  let built: Awaited<ReturnType<typeof builtSite>>;
  beforeAll(async () => {
    built = await builtSite('/some-repo/', { [ADDRESS_VARIABLE]: ADDRESS });
  }, 120_000);

  it('has an HTML file for every page, 404.html, the preview pictures, sitemap.xml and .nojekyll', () => {
    const { result, outDir } = built;
    for (const page of result.pages) expect(existsSync(join(outDir, page.file))).toBe(true);
    for (const file of result.files) expect(existsSync(join(outDir, file))).toBe(true);
    expect(result.files).toContain('index.html');
    expect(result.files).toContain('404.html');
    expect(result.files).toContain('view/1UBQ/index.html');
    expect(result.files).toContain('sitemap.xml');
    expect(result.files).toContain('.nojekyll');
    expect(result.files.some((file) => /^og\/site-[0-9a-f]{8}\.png$/.test(file))).toBe(true);
    // In a folder, robots.txt would never be read: it is left out and the report says why.
    expect(result.files).not.toContain('robots.txt');
    expect(prerenderReport(result)).toContain('No robots.txt was written');
    expect(prerenderReport(result)).toContain(`${ADDRESS}/ (as GitHub reports it)`);
  });

  it('every page has its own title, description, full address and preview picture, and its content', () => {
    const { result, read } = built;
    for (const page of result.pages) {
      if (page.kind === 'not-found') continue;
      const html = read(page.file);
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
      expect(title).toBe(page.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
      expect(html.match(/<title>/g)).toHaveLength(1);
      expect(html.match(/<meta name="description"/g)).toHaveLength(1);
      expect(html).toContain(`<link rel="canonical" href="${ADDRESS}${page.sitePath}" />`);
      expect(html).toContain(`<meta property="og:url" content="${ADDRESS}${page.sitePath}" />`);
      const picture = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1] ?? '';
      expect(picture.startsWith(`${ADDRESS}/og/`)).toBe(true);
      expect(existsSync(join(built.outDir, picture.slice(ADDRESS.length + 1)))).toBe(true);
      // Drawn into the page, or (the viewer) left for the site to draw, with the start page for browsers without JavaScript.
      if (page.drawn) expect(html).toContain('<div id="root"><div class="shell"');
      else expect(html).toContain(`${EMPTY_ROOT}\n    <noscript><div class="shell"`);
      // What applies the theme before the first paint is there once.
      expect(html.match(/<style id="site-variables">/g)).toHaveLength(1);
      expect(html).not.toContain('<!--page:head-->');
    }
  });

  it('never puts one <noscript> inside another (a browser with JavaScript would draw what follows the inner one)', () => {
    for (const page of built.result.pages) {
      const html = built.read(page.file);
      let open = 0;
      for (const tag of html.matchAll(/<(\/?)noscript\b[^>]*>/g)) {
        open += tag[1] === '/' ? -1 : 1;
        expect(open === 0 || open === 1, `${page.file}: <noscript> inside <noscript>`).toBe(true);
      }
      expect(open, page.file).toBe(0);
      // The sentence for a browser without JavaScript is in every page, drawn or not.
      expect(html, page.file).toContain('protein-stage__noscript');
    }
  });

  it('every link and file address in the pages starts with the base path', () => {
    for (const page of built.result.pages) {
      const html = built.read(page.file);
      for (const match of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) expect(match[1].startsWith('/some-repo/')).toBe(true);
    }
  });

  it('the start page and the About page describe the person; other pages do not', () => {
    for (const page of built.result.pages) {
      const has = built.read(page.file).includes('<script type="application/ld+json">');
      expect(has).toBe(page.aboutPerson);
    }
    const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(built.read('index.html'))?.[1] ?? '{}') as { '@graph'?: { '@type': string; name?: string }[] };
    expect(data['@graph']?.map((node) => node['@type'])).toEqual(['WebSite', 'Person']);
  });

  it('404.html keeps its root empty, is kept out of search engines, and still says "page not found" without JavaScript', () => {
    const html = built.read('404.html');
    expect(html).toContain(`${EMPTY_ROOT}\n    <noscript><div class="shell"`);
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain('rel="canonical"');
    expect(html).toContain('<script type="module" src="/some-repo/assets/main.js"></script>');
  });

  it('nothing that says TODO reaches a published file', () => {
    for (const file of built.result.files) {
      if (!/\.(html|xml|txt)$/.test(file)) continue;
      expect(built.read(file)).not.toContain('TODO');
    }
  });

  it('sitemap.xml lists the pages of the site and not the viewer', () => {
    const xml = built.read('sitemap.xml');
    const listed = built.result.pages.filter((page) => page.listed);
    expect(xml.match(/<loc>/g)).toHaveLength(listed.length);
    for (const page of listed) expect(xml).toContain(`<loc>${ADDRESS}${page.sitePath}</loc>`);
    expect(xml).not.toContain('/view/');
  });
});

describe('the finished site when its address is not known (a build on your own computer)', () => {
  it('still writes every page, and leaves out only what needs the address', async () => {
    const { result, read, outDir } = await builtSite('/', {});
    for (const page of result.pages) expect(existsSync(join(outDir, page.file))).toBe(true);
    expect(result.address.address).toBeNull();
    expect(result.files).not.toContain('sitemap.xml');
    expect(result.files).not.toContain('robots.txt');
    const home = read('index.html');
    expect(home).toContain('<div id="root"><div class="shell"');
    expect(home).toContain('<meta property="og:title"');
    expect(home).not.toContain('rel="canonical"');
    expect(home).not.toContain('og:image');
    expect(home).not.toContain('og:url');
    expect(prerenderReport(result)).toContain(WITHOUT_ADDRESS);
  }, 120_000);

  it('writes robots.txt for a site at the top of its domain', async () => {
    const { result, read } = await builtSite('/', { [ADDRESS_VARIABLE]: 'https://example-name.github.io' });
    expect(result.files).toContain('robots.txt');
    expect(read('robots.txt')).toContain('Sitemap: https://example-name.github.io/sitemap.xml');
    expect(read('index.html')).toContain('<link rel="canonical" href="https://example-name.github.io/" />');
  }, 120_000);
});
