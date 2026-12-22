/**
 * treeModel: works out which rows the menu shows. No screen code in here, so
 * it can be tested on its own (treeModel.test.ts).
 *
 *   menuSections()                         every section that is shown, with what hangs under it
 *   viewTree(sections, { expanded, filter })   the rows to draw right now
 *   highlight('Gō model', 'go')            the label cut into matching and other pieces
 *   keyTarget(rows, 'igem', 'ArrowDown')   where an arrow key leads
 *
 * The filter rule: a row that matches stays; the section of a matching row
 * stays and opens; everything else is left out. A section whose own name
 * matches stays even when nothing inside it matches.
 */
import { highlight as highlightText, isItemSectionId, itemsIn, matches, pages, queryWords, visibleSections } from '../../content';
import type { MenuSection, SectionId, TextPiece } from '../../content';

/** One row inside a section: an item, or a heading of the About page. */
export interface TreeLeaf {
  key: string;
  label: string;
  /** Address in content form ("/igem/igem-2025", "/about"). */
  to: string;
  /** A heading on that page. */
  hash?: string;
}

/** A top-level row of the menu and what hangs under it. */
export interface TreeSection {
  id: SectionId;
  label: string;
  to: string;
  /** What the leaves are: decides the words read out with the count. */
  kind: 'items' | 'headings' | 'none';
  leaves: TreeLeaf[];
}

/** A section as it is drawn right now. */
export interface ViewSection extends TreeSection {
  /** The rows under it that are shown (all of them, or the ones that match the filter). */
  shown: TreeLeaf[];
  /** The branch is open. Always true while the filter shows something inside. */
  open: boolean;
  /** The visitor can open and close it (not while the filter is in charge). */
  canToggle: boolean;
}

export interface TreeView {
  sections: ViewSection[];
  filtering: boolean;
  /** How many rows match the filter (0 when not filtering). */
  matchCount: number;
}

/** One menu section with its leaves: its items, or the headings of the About page. */
export function toTreeSection(section: MenuSection): TreeSection {
  const base = { id: section.id, label: section.name, to: section.path };
  if (isItemSectionId(section.id)) {
    const leaves = itemsIn(section.id).map((item) => ({ key: item.slug, label: item.title, to: item.path }));
    return { ...base, kind: 'items', leaves };
  }
  if (section.id === 'about') {
    const leaves = pages.about.headings.map((heading) => ({ key: heading.id, label: heading.text, to: section.path, hash: heading.id }));
    return { ...base, kind: 'headings', leaves };
  }
  return { ...base, kind: 'none', leaves: [] };
}

/** The sections of the menu, in the order of settings.yml, hidden ones left out. */
export function menuSections(): TreeSection[] {
  return visibleSections().map(toTreeSection);
}

export function viewTree(sections: readonly TreeSection[], state: { expanded: ReadonlySet<string>; filter: string }): TreeView {
  const filtering = queryWords(state.filter).length > 0;
  if (!filtering) {
    return {
      filtering,
      matchCount: 0,
      sections: sections.map((section) => ({
        ...section,
        shown: section.leaves,
        open: section.leaves.length > 0 && state.expanded.has(section.id),
        canToggle: section.leaves.length > 0,
      })),
    };
  }
  let matchCount = 0;
  const kept: ViewSection[] = [];
  for (const section of sections) {
    const own = matches(state.filter, section.label);
    const shown = section.leaves.filter((leaf) => matches(state.filter, leaf.label));
    if (!own && shown.length === 0) continue;
    matchCount += shown.length + (own ? 1 : 0);
    kept.push({ ...section, shown, open: shown.length > 0, canToggle: false });
  }
  return { filtering, matchCount, sections: kept };
}

/** The first row that matches the filter: where Enter in the filter box leads. */
export function firstMatch(view: TreeView, filter: string): { to: string; hash?: string } | null {
  if (!view.filtering) return null;
  for (const section of view.sections) {
    if (matches(filter, section.label)) return { to: section.to };
    const leaf = section.shown[0];
    if (leaf) return { to: leaf.to, hash: leaf.hash };
  }
  return null;
}

/** The section a page belongs to: "/igem/igem-2025" and "/igem" give "igem". null for the start page and unknown pages. */
export function sectionOfPath(sections: readonly TreeSection[], path: string): SectionId | null {
  for (const section of sections) {
    if (section.to === '/') continue;
    if (path === section.to || path.startsWith(`${section.to}/`)) return section.id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Showing which part of a label matched
// ---------------------------------------------------------------------------

/** A piece of a label; `match` is true for what the visitor typed. */
export type LabelPiece = TextPiece;

/**
 * Cuts a label into the pieces that match the typed words and the pieces in
 * between, ignoring case and accents exactly as the search does. Every place a
 * word appears is marked.
 *   highlight('iGEM 2025', 'gem 20')  ->  i | GEM | ' ' | 20 | 25
 */
export function highlight(label: string, query: string): LabelPiece[] {
  return highlightText(label, query, true);
}

// ---------------------------------------------------------------------------
// Arrow keys
// ---------------------------------------------------------------------------

/** A row that is on screen, in the order it is drawn. */
export interface VisibleRow {
  /** The id of the row's link in the page. */
  id: string;
  /** The section the row is, or is in. */
  section: SectionId;
  depth: 0 | 1;
  /** Only for a section row: it has a branch the visitor can open and close. */
  canToggle: boolean;
  /** Only for a section row: rows of its branch are on screen. */
  open: boolean;
}

/**
 * The ids of the menu's rows. Each has two hyphens in a row ("menu--about"),
 * which the id of a heading in the text never has (headings become plain words
 * joined by single hyphens, see tools/content/markdown.ts). So a heading
 * called "Menu home" can never take the id of a menu row.
 */
export function sectionRowId(section: SectionId): string {
  return `menu--${section}`;
}

export function leafRowId(section: SectionId, key: string): string {
  return `menu--${section}--${key}`;
}

/** Every row on screen, top to bottom. */
export function visibleRows(view: TreeView): VisibleRow[] {
  const rows: VisibleRow[] = [];
  for (const section of view.sections) {
    rows.push({ id: sectionRowId(section.id), section: section.id, depth: 0, canToggle: section.canToggle, open: section.open });
    if (!section.open) continue;
    for (const leaf of section.shown) {
      rows.push({ id: leafRowId(section.id, leaf.key), section: section.id, depth: 1, canToggle: false, open: false });
    }
  }
  return rows;
}

export type TreeKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

export function isTreeKey(key: string): key is TreeKey {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End';
}

/** What a key does: move the keyboard to another row, open or close a branch, or nothing. */
export type KeyAction = { kind: 'focus'; id: string } | { kind: 'toggle'; section: SectionId } | { kind: 'none' };

/**
 * Up and Down step through the rows on screen; Home and End jump to the first
 * and last. Right opens a closed branch, or steps into an open one. Left
 * closes an open branch, or steps from a row inside a section up to the section.
 */
export function keyTarget(rows: readonly VisibleRow[], currentId: string, key: TreeKey): KeyAction {
  const index = rows.findIndex((row) => row.id === currentId);
  const none: KeyAction = { kind: 'none' };
  if (index === -1 || rows.length === 0) return none;
  const row = rows[index];
  const focus = (target: VisibleRow | undefined): KeyAction => (target && target.id !== currentId ? { kind: 'focus', id: target.id } : none);
  switch (key) {
    case 'ArrowDown':
      return focus(rows[index + 1]);
    case 'ArrowUp':
      return focus(rows[index - 1]);
    case 'Home':
      return focus(rows[0]);
    case 'End':
      return focus(rows[rows.length - 1]);
    case 'ArrowRight':
      if (row.depth !== 0) return none;
      if (row.open) return focus(rows[index + 1]);
      return row.canToggle ? { kind: 'toggle', section: row.section } : none;
    case 'ArrowLeft':
      if (row.depth === 1) return focus(rows.find((candidate) => candidate.depth === 0 && candidate.section === row.section));
      return row.open && row.canToggle ? { kind: 'toggle', section: row.section } : none;
  }
}
