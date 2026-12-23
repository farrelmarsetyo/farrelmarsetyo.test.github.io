import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { wording } from '../../content';
import { layoutCommands } from '../../state/layoutStore';
import { Toolbar } from './Toolbar';

/** What React writes for a piece of text. */
const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

describe('Toolbar', () => {
  const html = renderToString(<Toolbar />);

  it('is a named group of real buttons', () => {
    expect(html).toMatch(new RegExp(`^<div[^>]*role="group"[^>]*aria-label="${wording.toolbar.label}"`));
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBe(layoutCommands.expandableSections().length > 0 ? 5 : 3);
    for (const button of buttons) expect(button).toContain('type="button"');
  });

  it('names every sign for screen readers, and shows the name as a note for everyone else', () => {
    const names = [wording.toolbar.hideSidebars, wording.toolbar.filterMenu];
    if (layoutCommands.expandableSections().length > 0) names.push(wording.toolbar.expandAll, wording.toolbar.collapseAll);
    for (const name of names) {
      expect(html).toContain(`aria-label="${name}"`);
      expect(html).toContain(`<span class="toolbar__tip" aria-hidden="true">${name}</span>`);
    }
    for (const sign of [wording.signs.hideSidebars, wording.signs.filter]) expect(html).toContain(`aria-hidden="true">${escaped(sign)}</span>`);
  });

  it('carries the words a phone shows in place of the signs, each of them part of the spoken name', () => {
    const words: [string, string][] = [[wording.toolbar.filterMenu, wording.toolbar.filterShort]];
    if (layoutCommands.expandableSections().length > 0) {
      words.push([wording.toolbar.expandAll, wording.toolbar.expandAll], [wording.toolbar.collapseAll, wording.toolbar.collapseAll]);
    }
    for (const [name, word] of words) {
      expect(html).toMatch(new RegExp(`aria-label="${name}"[^>]*>.*?<span class="toolbar__word" aria-hidden="true">${word}</span>`));
      // Voice control looks for the word on the screen inside the name.
      expect(name.toLowerCase()).toContain(word.toLowerCase());
    }
  });

  it('marks the button the Shell gives the keyboard back to', () => {
    expect(html).toMatch(new RegExp(`<button[^>]*data-sidebars-toggle=""[^>]*aria-label="${wording.toolbar.hideSidebars}"`));
  });

  it('greys out "expand all" while everything is open, without taking it off the keyboard', () => {
    if (layoutCommands.expandableSections().length === 0) return;
    expect(html).toMatch(new RegExp(`aria-label="${wording.toolbar.expandAll}"[^>]*aria-disabled="true"`));
    expect(html).not.toMatch(new RegExp(`aria-label="${wording.toolbar.collapseAll}"[^>]*aria-disabled`));
    expect(html).not.toContain(' disabled');
  });

  it('shows the search button with the keys for other computers until the browser is known', () => {
    expect(html).toContain(`>${wording.toolbar.search}</span>`);
    expect(html).toContain(`<kbd class="toolbar__keys">${wording.toolbar.shortcutOther}</kbd>`);
    expect(html).toContain('aria-keyshortcuts="Control+K"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain(wording.toolbar.searchHint);
  });

  it('does not show the filter box until it is asked for', () => {
    expect(html).not.toContain('<input');
  });
});
