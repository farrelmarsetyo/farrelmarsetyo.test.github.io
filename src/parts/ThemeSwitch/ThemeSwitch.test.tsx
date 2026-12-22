import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { settings, wording } from '../../content';
import type { ThemeChoice } from '../../content';
import { ThemeSwitch, ThemeSwitchView } from './ThemeSwitch';
import { THEME_CHOICES, choiceForKey } from './themeKeys';

describe('the arrow keys of the theme switch', () => {
  it('go round the three choices like radio buttons', () => {
    expect(THEME_CHOICES).toEqual(['system', 'light', 'dark']);
    expect(choiceForKey('system', 'ArrowRight')).toBe('light');
    expect(choiceForKey('light', 'ArrowDown')).toBe('dark');
    expect(choiceForKey('dark', 'ArrowRight')).toBe('system');
    expect(choiceForKey('system', 'ArrowLeft')).toBe('dark');
    expect(choiceForKey('dark', 'ArrowUp')).toBe('light');
  });

  it('Home and End go to the first and last; other keys do nothing', () => {
    expect(choiceForKey('light', 'Home')).toBe('system');
    expect(choiceForKey('light', 'End')).toBe('dark');
    for (const key of ['Enter', ' ', 'Tab', 'a', 'Escape']) expect(choiceForKey('light', key)).toBeNull();
  });
});

describe('ThemeSwitchView', () => {
  const render = (choice: ThemeChoice): string => renderToString(<ThemeSwitchView choice={choice} onChoose={() => undefined} />);

  it('is a named group of three radio buttons with the words from wording.yml', () => {
    const html = render('system');
    expect(html).toMatch(new RegExp(`^<div[^>]*role="radiogroup"[^>]*aria-label="${wording.theme.label}"`));
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    for (const word of [wording.theme.system, wording.theme.light, wording.theme.dark]) expect(html).toContain(`>${word}</span>`);
    // "Auto" is explained, to the eye (on hover) and to screen readers.
    expect(html).toContain(`title="${wording.theme.systemHint}"`);
    expect(html).toContain(`(${wording.theme.systemHint})`);
  });

  it('checks exactly the chosen one, and only that one is reached with Tab', () => {
    for (const choice of THEME_CHOICES) {
      const html = render(choice);
      expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
      expect(html.match(/tabindex="0"/g)).toHaveLength(1);
      expect(html.match(/tabindex="-1"/g)).toHaveLength(2);
      expect(html).toMatch(new RegExp(`<button[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-choice="${choice}"`));
    }
  });
});

describe('ThemeSwitch', () => {
  it('starts on the theme set in settings.yml, on the server and in the first render', () => {
    expect(renderToString(<ThemeSwitch />)).toMatch(new RegExp(`aria-checked="true"[^>]*data-choice="${settings.theme}"`));
  });
});
