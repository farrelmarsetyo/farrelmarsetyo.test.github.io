import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildCommands, groupTitle } from '../../commands/commands';
import { recordingActions, testInput } from '../../commands/testInput';
import { fill, wording } from '../../content';
import { CommandPalette, PaletteWindow } from './CommandPalette';

const words = wording.palette;
const commands = buildCommands(testInput({ sidebarsHidden: true }), recordingActions().actions);

/** What React writes for a piece of text. */
function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

function window(query = ''): string {
  return renderToStaticMarkup(createElement(PaletteWindow, { titleId: 'title', onClose: () => undefined, commands, initialQuery: query }));
}

const attribute = (html: string, name: string): string | undefined => new RegExp(`<input[^>]* ${name}="([^"]*)"`).exec(html)?.[1];
const optionIds = (html: string): string[] => [...html.matchAll(/id="([^"]+)" role="option"/g)].map((match) => match[1]);

describe('the search-and-commands window', () => {
  it('is an empty, closed dialog until it is asked for (also on the server)', () => {
    const html = renderToStaticMarkup(createElement(CommandPalette));
    expect(html).toMatch(/^<dialog class="command-palette" aria-modal="true" aria-labelledby="[^"]+"><\/dialog>$/);
  });

  it('has a named text field that owns the list and points at the marked row', () => {
    const html = window();
    expect(html).toContain(`<h2 class="visually-hidden" id="title">${escaped(words.title)}</h2>`);
    expect(attribute(html, 'role')).toBe('combobox');
    expect(attribute(html, 'aria-label')).toBe(escaped(words.placeholder));
    // The grey hint is shown while the field is empty, and only to the eye.
    expect(html).toContain(`<span class="command-palette__placeholder" aria-hidden="true">${escaped(words.placeholder)}</span>`);
    expect(window('fold')).not.toContain('command-palette__placeholder');
    expect(attribute(html, 'aria-autocomplete')).toBe('list');
    expect(attribute(html, 'aria-expanded')).toBe('true');
    const listId = attribute(html, 'aria-controls');
    expect(html).toContain(`id="${listId}" role="listbox"`);
    // The first row is marked, and it is the only one.
    const rows = optionIds(html);
    expect(attribute(html, 'aria-activedescendant')).toBe(rows[0]);
    expect(new Set(rows).size).toBe(rows.length);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html.match(/aria-selected="false"/g)).toHaveLength(rows.length - 1);
    expect(html).toMatch(new RegExp(`id="${rows[0]}" role="option" aria-selected="true"`));
  });

  it('shows the suggestions under their group headings, each group named for screen readers', () => {
    const html = window();
    for (const group of ['pages', 'items', 'proteins', 'actions'] as const) {
      const heading = new RegExp(`role="group" aria-labelledby="([^"]+)"><div class="command-palette__heading ui-meta" id="([^"]+)" role="presentation">${escaped(groupTitle(group))}<`).exec(html);
      expect(heading?.[1]).toBe(heading?.[2]);
    }
    expect(html).toContain('>Home<');
    expect(html).toContain(escaped(fill(words.foldProtein, { protein: 'Ubiquitin' })));
    // Not a suggestion: only found by typing.
    expect(html).not.toContain(escaped(words.expandMenu));
    // Nothing is counted before something is typed.
    expect(html).toContain('<p class="command-palette__count" role="status"></p>');
  });

  it('marks the typed letters, counts the rows, and says what leaves the site or has a key of its own', () => {
    let html = window('fold ubi');
    expect(html).toContain('<mark>Fold</mark> <mark>Ubi</mark>quitin');
    expect(html).toContain(`role="status">${escaped(fill(words.resultCountOne, { count: 1 }))}</p>`);

    html = window('open');
    expect(html).toContain(`role="status">${escaped(fill(words.resultCountMany, { count: optionIds(html).length }))}</p>`);
    expect(html).toContain(`<span class="visually-hidden">${escaped(wording.accessibility.externalLink)}</span>`);

    html = window(words.showSidebars);
    expect(html).toContain(`<kbd class="command-palette__key">${escaped(words.keyClose)}</kbd>`);
  });

  it('says so when nothing matches, and then owns no list', () => {
    const html = window('zzzz');
    const message = escaped(fill(words.noResults, { query: 'zzzz' }));
    expect(html).toContain(`<p class="command-palette__empty">${message}</p>`);
    expect(html).toContain(`role="status"><span class="visually-hidden">${message}</span></p>`);
    expect(html).not.toContain('role="listbox"');
    expect(attribute(html, 'aria-expanded')).toBe('false');
    expect(attribute(html, 'aria-controls')).toBeUndefined();
    expect(attribute(html, 'aria-activedescendant')).toBeUndefined();
  });

  it('names its keys and its close button from the wording', () => {
    const html = window();
    for (const label of [words.keyMove, words.hintMove, words.keyRun, words.hintRun, words.keyClose, words.hintClose, words.close]) {
      expect(html).toContain(escaped(label));
    }
    expect(html).toMatch(new RegExp(`<button class="[^"]*command-palette__close" type="button">${escaped(words.close)}</button>`));
  });
});
