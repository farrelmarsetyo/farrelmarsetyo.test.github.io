import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';
import { settings, visibleItems, wording } from '../../content';
import { routes } from '../../routing';

const render = (initialPath: string): string => renderToString(createElement(App, { initialPath }));

/** What React writes for a piece of text, safe to put inside a regular expression. */
function written(text: string): string {
  const html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
  return html.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The opening tag of the first element with this class. */
function tagOf(html: string, className: string): string {
  return new RegExp(`<[a-z]+[^>]*class="${className}"[^>]*>`).exec(html)?.[0] ?? '';
}

describe('the phone sheet and bar, rendered without a browser', () => {
  it('is away on the start page: the protein comes first', () => {
    const html = render('/');
    const sheet = tagOf(html, 'mobile-sheet');
    expect(sheet).toContain('data-open="false"');
    expect(sheet).toContain('data-tab="menu"');
    expect(tagOf(html, 'mobile-sheet__scrim')).toContain('data-open="false"');
  });

  it('is up on the content for a direct link to an item, a page or an unknown address', () => {
    const item = visibleItems()[0];
    for (const path of [item ? `${item.path}/` : '/about/', '/about/', '/no-such-page/']) {
      const sheet = tagOf(render(path), 'mobile-sheet');
      expect(sheet).toContain('data-open="true"');
      expect(sheet).toContain('data-tab="content"');
    }
  });

  it('claims nothing that only a phone has before the screen width is known', () => {
    // The same HTML serves wide screens, where the sheet is only a wrapper around the two columns.
    for (const path of ['/', '/about/']) {
      const sheet = tagOf(render(path), 'mobile-sheet');
      expect(sheet).not.toContain('role=');
      expect(sheet).not.toContain('inert');
      expect(sheet).not.toContain('aria-label');
      expect(sheet).not.toContain('data-motion');
      expect(tagOf(render(path), 'mobile-bar__controls')).not.toContain('inert');
    }
  });

  it('always holds the menu and the content (they are the wide layout\'s columns too)', () => {
    for (const path of ['/', '/about/']) {
      const html = render(path);
      const inside = html.slice(html.indexOf('class="mobile-sheet"'), html.indexOf('class="shell__stage"'));
      expect(inside).toContain('data-sheet-part="menu"');
      expect(inside).toContain('data-sheet-part="content"');
      expect(inside).toContain('id="content"');
    }
  });

  it('has its words from wording.yml: the two halves and Close', () => {
    const html = render('/');
    const head = html.slice(html.indexOf('class="mobile-sheet__head"'), html.indexOf('data-sheet-part'));
    expect(head).toMatch(new RegExp(`>${written(wording.mobile.openMenu)}</button>`));
    expect(head).toMatch(new RegExp(`>${written(wording.content.label)}</button>`));
    expect(head).toMatch(new RegExp(`aria-label="${written(wording.mobile.close)}"`));
    expect(head).toMatch(new RegExp(`aria-label="${written(wording.mobile.sheetParts)}"`));
    // The half that shows is the pressed one.
    expect(head).toMatch(new RegExp(`aria-pressed="true"[^>]*>${written(wording.mobile.openMenu)}<`));
    expect(render('/about/')).toMatch(new RegExp(`aria-pressed="true"[^>]*>${written(wording.content.label)}<`));
  });

  it('bar: the name links to the start page, the button names what it does', () => {
    const closed = render('/');
    expect(closed).toMatch(new RegExp(`<a[^>]*class="mobile-bar__name"[^>]*href="${routes.hrefFor({ path: '/' })}"[^>]*>${written(settings.name)}</a>`));
    const button = (html: string): string => html.slice(html.indexOf('class="mobile-bar__start"'), html.indexOf('</button>', html.indexOf('class="mobile-bar__start"')));
    expect(tagOf(closed, 'mobile-bar__start')).toContain('data-sheet-toggle');
    expect(tagOf(closed, 'mobile-bar__start')).toContain('aria-controls="site-sheet"');
    expect(tagOf(closed, 'mobile-sheet')).toContain('id="site-sheet"');
    // Both words are there (the button keeps its width); screen readers get the one that applies.
    expect(button(closed)).toMatch(new RegExp(`aria-hidden="false"[^>]*>${written(wording.mobile.getStarted)}<`));
    expect(button(closed)).toMatch(new RegExp(`aria-hidden="true"[^>]*>${written(wording.mobile.close)}<`));
    const open = render('/about/');
    expect(button(open)).toMatch(new RegExp(`aria-hidden="true"[^>]*>${written(wording.mobile.getStarted)}<`));
    expect(button(open)).toMatch(new RegExp(`aria-hidden="false"[^>]*>${written(wording.mobile.close)}<`));
    expect(tagOf(open, 'mobile-bar')).toContain('data-sheet-open="true"');
  });

  it('bar: holds the protein\'s controls in their bar shape, once', () => {
    const html = render('/');
    const bar = html.slice(html.indexOf('class="mobile-bar"'));
    expect(bar.match(/fold-controls--bar/g)).toHaveLength(1);
    // In the order they are on screen, top to bottom and left to right, so that Tab follows what is seen.
    expect(bar.indexOf('mobile-bar__controls')).toBeLessThan(bar.indexOf('mobile-bar__identity'));
    expect(bar.indexOf('mobile-bar__identity')).toBeLessThan(bar.indexOf('mobile-bar__action'));
  });
});
