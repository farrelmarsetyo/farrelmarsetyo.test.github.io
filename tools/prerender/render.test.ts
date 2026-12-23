// Draws the real site (my-site/, as it is now) as HTML, the way the build does.
// Nothing here depends on what Farrel has written: it checks what must hold for any content.
import { describe, expect, it } from 'vitest';
import { site } from '../../src/content';
import { NOT_FOUND_PATH, listPages } from './pages.ts';
import { render, routes } from './entry.tsx';

const pages = listPages(site, routes);

describe('every page of the real site, drawn as HTML', () => {
  it('has the start page, the four bundled proteins in the viewer, and 404.html', () => {
    const files = pages.map((page) => page.file);
    expect(files[0]).toBe('index.html');
    for (const id of ['1L2Y', '1YRF', '1PGB', '1UBQ']) expect(files).toContain(`view/${id}/index.html`);
    expect(files[files.length - 1]).toBe('404.html');
    // Every item that names a structure has its viewer page.
    for (const item of site.items) {
      if (item.pdbId !== null && routes.parseSitePath(routes.sitePathFor({ path: item.path })).route.kind === 'item') expect(files).toContain(`view/${item.pdbId}/index.html`);
    }
  });

  it('shows the name, the menu and the content without a browser, and never the word TODO', () => {
    for (const page of pages) {
      const html = render(page.renderPath);
      expect(html.startsWith('<div class="shell"')).toBe(true);
      expect(html).toContain(site.settings.name);
      expect(html).toContain('id="content"');
      expect(html).not.toContain('TODO');
      expect(`${page.title} ${page.description}`).not.toContain('TODO');
      expect(page.title).not.toBe('');
    }
  });

  it("shows each item's title and each page's own heading in its HTML", () => {
    for (const page of pages) {
      if (page.kind !== 'item') continue;
      const item = site.items.find((candidate) => routes.sitePathFor({ path: candidate.path }) === page.sitePath);
      expect(item).toBeDefined();
      if (!item) continue;
      // As HTML writes it (& becomes &amp;).
      const escaped = item.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
      expect(render(page.renderPath)).toContain(escaped);
    }
    expect(render(NOT_FOUND_PATH)).toContain(site.wording.content.pageNotFound);
  });

  it('draws the same HTML every time (the browser must find exactly what was written)', () => {
    for (const page of pages.slice(0, 4)) expect(render(page.renderPath)).toBe(render(page.renderPath));
  });

  it('writes links with the base path of the build', () => {
    const home = render('/');
    for (const match of home.matchAll(/href="(\/[^"]*)"/g)) expect(match[1].startsWith(routes.base)).toBe(true);
  });
});
