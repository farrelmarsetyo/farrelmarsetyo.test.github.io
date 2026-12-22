import { afterEach, describe, expect, it } from 'vitest';
import { settings } from '../content';
import { themeCommands, themeStore } from './themeStore';

afterEach(() => themeStore.reset());

describe('themeStore (without a browser)', () => {
  it('starts from the "theme" setting', () => {
    expect(typeof window).toBe('undefined');
    expect(themeStore.getState().choice).toBe(settings.theme);
    expect(themeStore.getServerState().choice).toBe(settings.theme);
    expect(themeStore.getServerState().shown).toBe(settings.theme === 'dark' ? 'dark' : 'light');
  });

  it('takes a choice, and shows it', () => {
    themeCommands.choose('dark');
    expect(themeStore.getState()).toEqual({ choice: 'dark', shown: 'dark' });
    themeCommands.choose('light');
    expect(themeStore.getState()).toEqual({ choice: 'light', shown: 'light' });
    // "system" without a device to ask counts as light.
    themeCommands.choose('system');
    expect(themeStore.getState()).toEqual({ choice: 'system', shown: 'light' });
    // The server's view never changes.
    expect(themeStore.getServerState().choice).toBe(settings.theme);
  });

  it('toggles between light and dark from what is shown', () => {
    themeCommands.choose('light');
    themeCommands.toggle();
    expect(themeStore.getState().shown).toBe('dark');
    themeCommands.toggle();
    expect(themeStore.getState().shown).toBe('light');
  });

  it('does not fail when start() is called without a browser', () => {
    expect(() => themeCommands.start()).not.toThrow();
  });
});
