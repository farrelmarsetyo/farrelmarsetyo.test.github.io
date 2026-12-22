import { describe, expect, it } from 'vitest';
import { shortcutFor } from './shortcuts';
import type { KeyPress, ShortcutSituation } from './shortcuts';

const key = (name: string, more: Partial<KeyPress> = {}): KeyPress => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });
const calm: ShortcutSituation = { apple: false, typing: false, dialogOpen: false, sidebarsHidden: false, singleKeys: true };
const mac: ShortcutSituation = { ...calm, apple: true };

describe('the keys that work anywhere', () => {
  it('Ctrl+K opens the window, also from a text field and while it is open', () => {
    expect(shortcutFor(key('k', { ctrlKey: true }), calm)).toBe('toggle-palette');
    expect(shortcutFor(key('K', { ctrlKey: true }), calm)).toBe('toggle-palette');
    expect(shortcutFor(key('k', { ctrlKey: true }), { ...calm, typing: true })).toBe('toggle-palette');
    expect(shortcutFor(key('k', { ctrlKey: true }), { ...calm, typing: true, dialogOpen: true })).toBe('toggle-palette');
  });

  it('on an Apple computer it is Cmd+K, and Ctrl+K is left to the text field', () => {
    expect(shortcutFor(key('k', { metaKey: true }), mac)).toBe('toggle-palette');
    expect(shortcutFor(key('k', { ctrlKey: true }), mac)).toBeNull();
    expect(shortcutFor(key('k', { metaKey: true }), calm)).toBeNull();
    expect(shortcutFor(key('k', { metaKey: true, ctrlKey: true }), mac)).toBeNull();
    expect(shortcutFor(key('k', { metaKey: true, ctrlKey: true }), calm)).toBeNull();
  });

  it('never takes K with another modifier, or K alone', () => {
    expect(shortcutFor(key('k'), calm)).toBeNull();
    expect(shortcutFor(key('k', { ctrlKey: true, shiftKey: true }), calm)).toBeNull();
    expect(shortcutFor(key('k', { ctrlKey: true, altKey: true }), calm)).toBeNull();
    expect(shortcutFor(key('k', { metaKey: true, shiftKey: true }), mac)).toBeNull();
    expect(shortcutFor(key('k', { altKey: true }), calm)).toBeNull();
  });

  it('"/" goes to the search box of the content, with or without Shift', () => {
    expect(shortcutFor(key('/'), calm)).toBe('search-content');
    expect(shortcutFor(key('/', { shiftKey: true }), calm)).toBe('search-content');
  });

  it('"/" is left alone while typing, under an open window, with a modifier, or when turned off', () => {
    expect(shortcutFor(key('/'), { ...calm, typing: true })).toBeNull();
    expect(shortcutFor(key('/'), { ...calm, dialogOpen: true })).toBeNull();
    expect(shortcutFor(key('/', { ctrlKey: true }), calm)).toBeNull();
    expect(shortcutFor(key('/', { metaKey: true }), mac)).toBeNull();
    expect(shortcutFor(key('/', { altKey: true }), calm)).toBeNull();
    expect(shortcutFor(key('/'), { ...calm, singleKeys: false })).toBeNull();
  });

  it('Escape brings the side columns back, only while they are hidden', () => {
    const hidden = { ...calm, sidebarsHidden: true };
    expect(shortcutFor(key('Escape'), hidden)).toBe('show-sidebars');
    expect(shortcutFor(key('Escape'), calm)).toBeNull();
    expect(shortcutFor(key('Escape'), { ...hidden, dialogOpen: true })).toBeNull();
    expect(shortcutFor(key('Escape'), { ...hidden, typing: true })).toBeNull();
    expect(shortcutFor(key('Escape', { shiftKey: true }), hidden)).toBeNull();
    expect(shortcutFor(key('Escape', { ctrlKey: true }), hidden)).toBeNull();
    // Turning "/" off does not touch Escape.
    expect(shortcutFor(key('Escape'), { ...hidden, singleKeys: false })).toBe('show-sidebars');
  });

  it('leaves a key that something else has used, that is held down, or that composes a character', () => {
    const hidden = { ...calm, sidebarsHidden: true };
    // The protein uses Escape to let go of a residue and marks the event as used.
    expect(shortcutFor(key('Escape', { defaultPrevented: true }), hidden)).toBeNull();
    expect(shortcutFor(key('k', { ctrlKey: true, defaultPrevented: true }), calm)).toBeNull();
    expect(shortcutFor(key('k', { ctrlKey: true, repeat: true }), calm)).toBeNull();
    expect(shortcutFor(key('/', { repeat: true }), calm)).toBeNull();
    expect(shortcutFor(key('/', { isComposing: true }), calm)).toBeNull();
  });

  it('takes no other key: letters, digits and arrows stay with the page and the protein', () => {
    const hidden = { ...calm, sidebarsHidden: true };
    for (const name of ['a', 's', 'j', '?', '0', '+', '-', 'Home', 'ArrowLeft', 'ArrowUp', ' ', 'Enter', 'Tab']) {
      expect(shortcutFor(key(name), hidden)).toBeNull();
    }
  });
});
