/**
 * layoutStore: how the page is arranged right now. Whether the side columns
 * are hidden, how wide the content column is, which branches of the menu are
 * open, what is typed in the menu filter, and whether the command palette or
 * the phone sheet is open.
 * Farrel: the starting widths and the side of the menu are in
 * my-site/settings.yml. You do not need to open this file.
 *
 * Only the content column's width is remembered between visits. Everything
 * else starts fresh on every visit.
 *
 *   useStore(layoutStore, (s) => s.sidebarsHidden)
 *   layoutCommands.toggleSidebars()
 */
import { settings, visibleSections } from '../content';
import { createStore } from './createStore';
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN, STORAGE_KEYS, readStored, writeStored } from './storage';

/** The two halves of the phone sheet. */
export type SheetTab = 'menu' | 'content';

export interface LayoutState {
  /** Desktop only: both side columns are hidden and only the protein shows. */
  sidebarsHidden: boolean;
  /** Width the visitor dragged the content column to, in pixels. null = the width from settings.yml. */
  contentWidth: number | null;
  /** Ids of the menu sections whose branch is open (a SectionId such as "igem"). Replaced, never changed in place. */
  expanded: ReadonlySet<string>;
  /** What is typed into the menu's filter box. '' = no filter. */
  menuFilter: string;
  /** The menu's filter box is showing. */
  menuFilterOpen: boolean;
  paletteOpen: boolean;
  /**
   * Phones: is the "Get started" sheet up? null = the visitor has not opened
   * or closed it yet (the phone layout then decides from the address: a deep
   * link opens it, the start page does not). Opened and closed by
   * src/parts/MobileSheet/sheetActions.ts, which also looks after the
   * browser's Back button.
   */
  sheetOpen: boolean | null;
  sheetTab: SheetTab;
}

/** The sections that can be opened in the menu. */
function expandable(): string[] {
  return visibleSections()
    .filter((section) => section.id !== 'home' && section.id !== 'contact' && section.count > 0)
    .map((section) => section.id);
}

export const layoutStore = createStore<LayoutState>(() => ({
  sidebarsHidden: false,
  contentWidth: null,
  // Everything open to begin with: the whole site is visible at a glance.
  expanded: new Set(expandable()),
  menuFilter: '',
  menuFilterOpen: false,
  paletteOpen: false,
  sheetOpen: null,
  sheetTab: 'menu',
}));

export function clampContentWidth(px: number): number {
  return Math.round(Math.min(CONTENT_WIDTH_MAX, Math.max(CONTENT_WIDTH_MIN, px)));
}

function showContentWidth(px: number | null): void {
  if (typeof document === 'undefined') return;
  // The grid reads --content-width. Removing the override gives the width from settings.yml back.
  if (px === null) document.documentElement.style.removeProperty('--content-width');
  else document.documentElement.style.setProperty('--content-width', `${px}px`);
}

let started = false;

export const layoutCommands = {
  /** Pick up the remembered column width. Called once by src/main.tsx; the <head> script has already applied it. */
  start(): void {
    if (started || typeof window === 'undefined') return;
    started = true;
    const stored = Number.parseInt(readStored(STORAGE_KEYS.contentWidth) ?? '', 10);
    if (Number.isFinite(stored) && stored >= CONTENT_WIDTH_MIN && stored <= CONTENT_WIDTH_MAX) {
      layoutStore.setState({ contentWidth: stored });
      showContentWidth(stored);
    }
  },

  setSidebarsHidden(hidden: boolean): void {
    layoutStore.setState({ sidebarsHidden: hidden });
  },
  toggleSidebars(): void {
    layoutStore.setState({ sidebarsHidden: !layoutStore.getState().sidebarsHidden });
  },

  /** While dragging: show the width without remembering it yet (pass remember: true on release). */
  setContentWidth(px: number, remember = true): void {
    const width = clampContentWidth(px);
    showContentWidth(width);
    layoutStore.setState({ contentWidth: width });
    if (remember) writeStored(STORAGE_KEYS.contentWidth, String(width));
  },
  /** Back to the width from settings.yml (double-click on the column's edge). */
  resetContentWidth(): void {
    showContentWidth(null);
    layoutStore.setState({ contentWidth: null });
    writeStored(STORAGE_KEYS.contentWidth, null);
  },
  /** The width in use, in pixels. */
  contentWidth(): number {
    return layoutStore.getState().contentWidth ?? settings.layout.contentWidth;
  },

  toggleSection(id: string): void {
    const next = new Set(layoutStore.getState().expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    layoutStore.setState({ expanded: next });
  },
  /** Open one branch (used to reveal the page that is open). */
  expandSection(id: string): void {
    if (layoutStore.getState().expanded.has(id)) return;
    layoutStore.setState({ expanded: new Set([...layoutStore.getState().expanded, id]) });
  },
  expandAll(): void {
    layoutStore.setState({ expanded: new Set(expandable()) });
  },
  collapseAll(): void {
    if (layoutStore.getState().expanded.size > 0) layoutStore.setState({ expanded: new Set() });
  },
  /** The ids that expandAll() opens. */
  expandableSections(): string[] {
    return expandable();
  },

  setMenuFilter(text: string): void {
    layoutStore.setState({ menuFilter: text });
  },
  openMenuFilter(): void {
    layoutStore.setState({ menuFilterOpen: true });
  },
  /** Close the filter box and forget what was typed. */
  closeMenuFilter(): void {
    layoutStore.setState({ menuFilterOpen: false, menuFilter: '' });
  },

  openPalette(): void {
    layoutStore.setState({ paletteOpen: true });
  },
  closePalette(): void {
    layoutStore.setState({ paletteOpen: false });
  },
  togglePalette(): void {
    layoutStore.setState({ paletteOpen: !layoutStore.getState().paletteOpen });
  },
};
