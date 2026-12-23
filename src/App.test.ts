import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { featuredItems, fill, pages, sectionName, settings, visibleItems, visibleSections, wording } from './content';
import { leadOfBio } from './parts/Identity/bioLead';
import { routes } from './routing';
import { proteinStore } from './state/proteinStore';

/** What React writes for a piece of text. */
function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

const render = (initialPath: string): string => renderToString(createElement(App, { initialPath }));

/** The part of the page inside <main>. */
function mainOf(html: string): string {
  return /<main[^>]*>([\s\S]*)<\/main>/.exec(html)?.[1] ?? '';
}

describe('the App rendered on the server', () => {
  it('needs no browser', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    expect(() => render('/')).not.toThrow();
  });

  it('shows the name, the bio and the menu on every address', () => {
    const anItem = visibleItems()[0];
    for (const path of ['/', anItem ? `${anItem.path}/` : '/', '/about/', '/no-such-page/']) {
      const html = render(path);
      expect(html).toContain(escaped(settings.name));
      // The whole bio is in the page: the first sentences, and the rest that "More" opens.
      const bio = leadOfBio(settings.bioHtml);
      expect(bio.lead + bio.rest).toBe(settings.bioHtml);
      expect(html).toContain(`>${bio.lead}</span>`);
      if (bio.rest !== '') expect(html).toContain(`>${bio.rest}</span>`);
      expect(html).toContain(`aria-label="${escaped(wording.menu.label)}"`);
      for (const section of visibleSections()) {
        expect(html).toContain(`href="${routes.hrefFor({ path: section.path })}"`);
        expect(html).toContain(`>${escaped(section.name)}<`);
      }
      // The skip link, the protein's place and both shapes of its controls (CSS shows the right one).
      expect(html).toContain(escaped(wording.accessibility.skipToContent));
      expect(html).toContain('class="protein-stage"');
      expect(html.match(/class="protein-stage"/g)).toHaveLength(1);
      expect(html).toContain('fold-controls--panel');
      expect(html).toContain('fold-controls--bar');
      expect(html).toContain(`data-menu-side="${settings.layout.menuSide}"`);
    }
  });

  it('shows the featured and recent items on the start page', () => {
    const main = mainOf(render('/'));
    // "Recent" heads the items that are not big cards. (While every finished item is a big card,
    // as when only the two iGEM projects are filled in, there is no such list and no heading.)
    const featured = new Set(featuredItems().map((item) => item.slug));
    const others = visibleItems().filter((item) => !featured.has(item.slug));
    if (others.length > 0 && featured.size > 0) expect(main).toContain(escaped(wording.content.recent));
    else expect(main).not.toContain(`>${escaped(wording.content.recent)}<`);
    for (const item of [...featuredItems(), ...visibleItems()]) {
      expect(main).toContain(escaped(item.title));
      expect(main).toContain(`href="${routes.hrefFor({ path: item.path })}"`);
    }
  });

  it('shows one item at its own address, with a way back', () => {
    const item = visibleItems()[0];
    expect(item).toBeDefined();
    const main = mainOf(render(`${item.path}/`));
    expect(main).toMatch(new RegExp(`<h1[^>]*data-route-focus[^>]*>${escaped(item.title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h1>`));
    expect(main).toContain(escaped(wording.content.back));
    if (item.summary) expect(main).toContain(escaped(item.summary));
    // Not the start page's list.
    expect(main).not.toContain(escaped(wording.content.recent));
  });

  it('shows a section list at the section address', () => {
    const section = visibleSections().find((s) => ['research', 'publications', 'igem', 'talks-and-awards'].includes(s.id));
    expect(section).toBeDefined();
    if (!section) return;
    const main = mainOf(render(`${section.path}/`));
    const inside = visibleItems().filter((item) => item.section === section.id);
    const outside = visibleItems().filter((item) => item.section !== section.id);
    for (const item of inside) expect(main).toContain(`href="${routes.hrefFor({ path: item.path })}"`);
    for (const item of outside) expect(main).not.toContain(`href="${routes.hrefFor({ path: item.path })}"`);
  });

  it('shows the About page', () => {
    const main = mainOf(render('/about/'));
    expect(pages.about.html.length).toBeGreaterThan(100);
    expect(main).toContain(pages.about.html);
    expect(main).toContain('data-route-focus');
  });

  it('shows a friendly message at an unknown address, and still the protein', () => {
    const html = render('/no-such-page/');
    const main = mainOf(html);
    expect(main).toContain(escaped(wording.content.pageNotFound));
    expect(main).toContain(escaped(wording.content.pageNotFoundText));
    // The button names the Home section as the menu does.
    expect(main).toContain(escaped(fill(wording.content.goHome, { home: sectionName('home') })));
    expect(main).not.toContain('{home}');
    expect(html).toContain('class="protein-stage"');
  });

  it('marks the open page in the menu', () => {
    expect(render('/about/')).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${routes.hrefFor({ path: '/about' })}"`));
    expect(render('/')).not.toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${routes.hrefFor({ path: '/about' })}"`));
  });

  it('keeps ?view= in the links, so the molecule viewer stays open while browsing', () => {
    const html = render('/about/?view=1ubq');
    expect(html).toContain(`href="${routes.hrefFor({ path: '/', view: '1UBQ' })}"`);
    expect(mainOf(html)).toContain(pages.about.html);
  });

  it('renders the same page twice in a row, whatever was rendered in between', () => {
    const first = render('/about/');
    render('/');
    render('/no-such-page/');
    expect(render('/about/')).toBe(first);
  });

  it('starts the protein with the values from settings.yml', () => {
    const state = proteinStore.getServerState();
    expect(state.proteinId).toBe(settings.protein.default);
    expect(state.heat).toBe(settings.protein.heat);
    expect(state.challengeOffered).toBe(settings.protein.challenge);
    const html = render('/');
    expect(html.includes(escaped(wording.challenge.start))).toBe(settings.protein.challenge);
  });
});
