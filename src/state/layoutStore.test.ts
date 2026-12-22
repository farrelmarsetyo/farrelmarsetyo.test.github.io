import { afterEach, describe, expect, it } from 'vitest';
import { settings, visibleSections } from '../content';
import { clampContentWidth, layoutCommands, layoutStore } from './layoutStore';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN } from './storage';

afterEach(() => layoutStore.reset());

describe('layoutStore', () => {
  it('starts with the columns shown, the menu open and nothing typed', () => {
    const state = layoutStore.getState();
    expect(state.sidebarsHidden).toBe(false);
    expect(state.contentWidth).toBeNull();
    expect(state.menuFilter).toBe('');
    expect(state.paletteOpen).toBe(false);
    expect(state.sheetOpen).toBeNull();
    // Every section with something under it is open.
    const withBranch = visibleSections().filter((s) => s.id !== 'home' && s.id !== 'contact' && s.count > 0).map((s) => s.id);
    expect([...state.expanded].sort()).toEqual([...withBranch].sort());
    expect(layoutCommands.contentWidth()).toBe(settings.layout.contentWidth);
  });

  it('gives the server the starting state whatever happened since', () => {
    layoutCommands.toggleSidebars();
    layoutCommands.openPalette();
    expect(layoutStore.getState().sidebarsHidden).toBe(true);
    expect(layoutStore.getServerState().sidebarsHidden).toBe(false);
    expect(layoutStore.getServerState().paletteOpen).toBe(false);
  });

  it('hides and shows the side columns', () => {
    layoutCommands.toggleSidebars();
    expect(layoutStore.getState().sidebarsHidden).toBe(true);
    layoutCommands.setSidebarsHidden(false);
    expect(layoutStore.getState().sidebarsHidden).toBe(false);
  });

  it('keeps the content width within its limits', () => {
    expect(clampContentWidth(10)).toBe(CONTENT_WIDTH_MIN);
    expect(clampContentWidth(5000)).toBe(CONTENT_WIDTH_MAX);
    expect(clampContentWidth(400.4)).toBe(400);
    layoutCommands.setContentWidth(5000);
    expect(layoutStore.getState().contentWidth).toBe(CONTENT_WIDTH_MAX);
    expect(layoutCommands.contentWidth()).toBe(CONTENT_WIDTH_MAX);
    layoutCommands.resetContentWidth();
    expect(layoutStore.getState().contentWidth).toBeNull();
  });

  it('opens and closes branches of the menu, one or all, with a new set each time', () => {
    const before = layoutStore.getState().expanded;
    layoutCommands.collapseAll();
    expect(layoutStore.getState().expanded.size).toBe(0);
    expect(layoutStore.getState().expanded).not.toBe(before);
    layoutCommands.toggleSection('igem');
    expect([...layoutStore.getState().expanded]).toEqual(['igem']);
    layoutCommands.expandSection('igem');
    expect([...layoutStore.getState().expanded]).toEqual(['igem']);
    layoutCommands.toggleSection('igem');
    expect(layoutStore.getState().expanded.size).toBe(0);
    layoutCommands.expandAll();
    expect([...layoutStore.getState().expanded].sort()).toEqual([...layoutCommands.expandableSections()].sort());
  });

  it('tells listeners only when something really changed', () => {
    let calls = 0;
    const stop = layoutStore.subscribe(() => calls++);
    layoutCommands.setMenuFilter('');
    layoutCommands.closePalette();
    expect(calls).toBe(0);
    layoutCommands.setMenuFilter('ig');
    layoutCommands.openMenuFilter();
    expect(calls).toBe(2);
    layoutCommands.closeMenuFilter();
    expect(layoutStore.getState().menuFilter).toBe('');
    expect(layoutStore.getState().menuFilterOpen).toBe(false);
    stop();
  });

  it('opens and closes the palette', () => {
    layoutCommands.togglePalette();
    expect(layoutStore.getState().paletteOpen).toBe(true);
    layoutCommands.togglePalette();
    expect(layoutStore.getState().paletteOpen).toBe(false);
    layoutCommands.openPalette();
    layoutCommands.closePalette();
    expect(layoutStore.getState().paletteOpen).toBe(false);
  });
});
