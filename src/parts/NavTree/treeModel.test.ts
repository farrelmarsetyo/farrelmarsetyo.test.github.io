import { describe, expect, it } from 'vitest';
import { itemsIn, pages, visibleSections } from '../../content';
import { firstMatch, highlight, isTreeKey, keyTarget, leafRowId, menuSections, sectionOfPath, sectionRowId, viewTree, visibleRows } from './treeModel';
import type { TreeSection } from './treeModel';

/** A made-up menu, so the rules are tested apart from what is in my-site/ today. */
const MENU: TreeSection[] = [
  { id: 'home', label: 'Home', to: '/', kind: 'none', leaves: [] },
  {
    id: 'research',
    label: 'Research',
    to: '/research',
    kind: 'items',
    leaves: [
      { key: 'go-model', label: 'A Gō model of villin', to: '/research/go-model' },
      { key: 'crispr', label: 'CRISPR screen', to: '/research/crispr' },
      { key: 'muscle', label: 'Muscle research notes', to: '/research/muscle' },
    ],
  },
  { id: 'igem', label: 'iGEM', to: '/igem', kind: 'items', leaves: [{ key: 'igem-2025', label: 'iGEM 2025', to: '/igem/igem-2025' }] },
  {
    id: 'about',
    label: 'About',
    to: '/about',
    kind: 'headings',
    leaves: [
      { key: 'bio', label: 'Bio', to: '/about', hash: 'bio' },
      { key: 'education', label: 'Education', to: '/about', hash: 'education' },
    ],
  },
  { id: 'contact', label: 'Contact', to: '/contact', kind: 'none', leaves: [] },
];

const ALL_OPEN = new Set(['research', 'igem', 'about']);
const labels = (view: ReturnType<typeof viewTree>): string[] => view.sections.flatMap((s) => [s.label, ...(s.open ? s.shown.map((leaf) => `  ${leaf.label}`) : [])]);

describe('the menu without a filter', () => {
  it('shows every section, and the rows of the open ones', () => {
    const view = viewTree(MENU, { expanded: new Set(['igem']), filter: '' });
    expect(view.filtering).toBe(false);
    expect(labels(view)).toEqual(['Home', 'Research', 'iGEM', '  iGEM 2025', 'About', 'Contact']);
    expect(view.sections.map((s) => s.open)).toEqual([false, false, true, false, false]);
  });

  it('lets the visitor open and close only sections that have something in them', () => {
    const view = viewTree(MENU, { expanded: ALL_OPEN, filter: '   ' });
    expect(view.sections.map((s) => s.canToggle)).toEqual([false, true, true, true, false]);
    // "home" in the set of open sections changes nothing: there is nothing under it.
    expect(viewTree(MENU, { expanded: new Set(['home']), filter: '' }).sections[0].open).toBe(false);
  });
});

describe('the menu with a filter', () => {
  it('keeps the rows that match and their sections, and opens those sections', () => {
    const view = viewTree(MENU, { expanded: new Set(), filter: 'crispr' });
    expect(view.filtering).toBe(true);
    expect(labels(view)).toEqual(['Research', '  CRISPR screen']);
    expect(view.sections[0].open).toBe(true);
    expect(view.sections[0].canToggle).toBe(false);
    expect(view.matchCount).toBe(1);
  });

  it('keeps a section whose own name matches, without the rows inside that do not', () => {
    const view = viewTree(MENU, { expanded: ALL_OPEN, filter: 'research' });
    // "Research" matches, and so does "Muscle research notes"; the other two rows are left out.
    expect(labels(view)).toEqual(['Research', '  Muscle research notes']);
    expect(view.matchCount).toBe(2);
    const contact = viewTree(MENU, { expanded: ALL_OPEN, filter: 'contact' });
    expect(labels(contact)).toEqual(['Contact']);
    expect(contact.sections[0].open).toBe(false);
  });

  it('ignores case and accents, and wants every typed word', () => {
    expect(labels(viewTree(MENU, { expanded: ALL_OPEN, filter: 'GO VILLIN' }))).toEqual(['Research', '  A Gō model of villin']);
    expect(labels(viewTree(MENU, { expanded: ALL_OPEN, filter: 'go crispr' }))).toEqual([]);
  });

  it('keeps the true size of a section next to what is shown', () => {
    const [research] = viewTree(MENU, { expanded: ALL_OPEN, filter: 'crispr' }).sections;
    expect(research.shown).toHaveLength(1);
    expect(research.leaves).toHaveLength(3);
  });

  it('shows nothing when nothing matches', () => {
    const view = viewTree(MENU, { expanded: ALL_OPEN, filter: 'zebrafish' });
    expect(view.sections).toEqual([]);
    expect(view.matchCount).toBe(0);
    expect(firstMatch(view, 'zebrafish')).toBeNull();
  });

  it('finds where Enter leads: the first row that matches', () => {
    const find = (filter: string) => firstMatch(viewTree(MENU, { expanded: ALL_OPEN, filter }), filter);
    expect(find('crispr')).toEqual({ to: '/research/crispr', hash: undefined });
    expect(find('igem')).toEqual({ to: '/igem' });
    expect(find('educ')).toEqual({ to: '/about', hash: 'education' });
    expect(find('')).toBeNull();
  });
});

describe('which section a page belongs to', () => {
  it('knows items, section pages and headings', () => {
    expect(sectionOfPath(MENU, '/research/crispr')).toBe('research');
    expect(sectionOfPath(MENU, '/igem')).toBe('igem');
    expect(sectionOfPath(MENU, '/about')).toBe('about');
  });

  it('gives none for the start page and unknown pages', () => {
    expect(sectionOfPath(MENU, '/')).toBeNull();
    expect(sectionOfPath(MENU, '/nowhere')).toBeNull();
    // Not fooled by an address that merely starts with the same letters.
    expect(sectionOfPath(MENU, '/igem-archive')).toBeNull();
  });
});

describe('showing which part of a label matched', () => {
  const marked = (label: string, query: string): string => highlight(label, query).map((piece) => (piece.match ? `[${piece.text}]` : piece.text)).join('');

  it('marks every typed word wherever it occurs', () => {
    expect(marked('iGEM 2025', 'gem 20')).toBe('i[GEM] [20]25');
    expect(marked('Test project 11', '1')).toBe('Test project [11]');
  });

  it('ignores case and accents but keeps the label as it was written', () => {
    expect(marked('A Gō model of villin', 'GO')).toBe('A [Gō] model of villin');
    expect(marked('Café ﬁlter', 'cafe fi')).toBe('[Café] [ﬁ]lter');
  });

  it('gives the pieces back in order, together making up the label', () => {
    const label = 'IISMA award — exchange at Newcastle University';
    for (const query of ['a', 'award new', 'zzz', '—', ' ']) {
      expect(highlight(label, query).map((piece) => piece.text).join('')).toBe(label);
    }
  });

  it('marks nothing without a query or without a match', () => {
    expect(highlight('Home', '')).toEqual([{ text: 'Home', match: false }]);
    expect(highlight('Home', 'xyz')).toEqual([{ text: 'Home', match: false }]);
    expect(highlight('', 'a')).toEqual([{ text: '', match: false }]);
  });
});

describe('the arrow keys', () => {
  const open = visibleRows(viewTree(MENU, { expanded: new Set(['research', 'about']), filter: '' }));
  const ids = open.map((row) => row.id);

  it('lists the rows on screen, top to bottom', () => {
    expect(ids).toEqual([
      'menu--home',
      'menu--research',
      'menu--research--go-model',
      'menu--research--crispr',
      'menu--research--muscle',
      'menu--igem',
      'menu--about',
      'menu--about--bio',
      'menu--about--education',
      'menu--contact',
    ]);
    expect(sectionRowId('igem')).toBe('menu--igem');
    expect(leafRowId('about', 'bio')).toBe('menu--about--bio');
  });

  it('Down and Up step through the rows and stop at the ends', () => {
    expect(keyTarget(open, 'menu--home', 'ArrowDown')).toEqual({ kind: 'focus', id: 'menu--research' });
    expect(keyTarget(open, 'menu--research--muscle', 'ArrowDown')).toEqual({ kind: 'focus', id: 'menu--igem' });
    expect(keyTarget(open, 'menu--igem', 'ArrowUp')).toEqual({ kind: 'focus', id: 'menu--research--muscle' });
    expect(keyTarget(open, 'menu--home', 'ArrowUp')).toEqual({ kind: 'none' });
    expect(keyTarget(open, 'menu--contact', 'ArrowDown')).toEqual({ kind: 'none' });
  });

  it('Home and End jump to the first and last row', () => {
    expect(keyTarget(open, 'menu--about--bio', 'Home')).toEqual({ kind: 'focus', id: 'menu--home' });
    expect(keyTarget(open, 'menu--about--bio', 'End')).toEqual({ kind: 'focus', id: 'menu--contact' });
    expect(keyTarget(open, 'menu--home', 'Home')).toEqual({ kind: 'none' });
  });

  it('Right opens a closed section, then steps into it', () => {
    expect(keyTarget(open, 'menu--igem', 'ArrowRight')).toEqual({ kind: 'toggle', section: 'igem' });
    expect(keyTarget(open, 'menu--research', 'ArrowRight')).toEqual({ kind: 'focus', id: 'menu--research--go-model' });
    // Nothing to open under Home, and nothing to the right of a row inside a section.
    expect(keyTarget(open, 'menu--home', 'ArrowRight')).toEqual({ kind: 'none' });
    expect(keyTarget(open, 'menu--research--crispr', 'ArrowRight')).toEqual({ kind: 'none' });
  });

  it('Left steps out to the section, then closes it', () => {
    expect(keyTarget(open, 'menu--research--crispr', 'ArrowLeft')).toEqual({ kind: 'focus', id: 'menu--research' });
    expect(keyTarget(open, 'menu--research', 'ArrowLeft')).toEqual({ kind: 'toggle', section: 'research' });
    expect(keyTarget(open, 'menu--igem', 'ArrowLeft')).toEqual({ kind: 'none' });
  });

  it('does not open or close anything while the filter decides what is open', () => {
    const filtered = visibleRows(viewTree(MENU, { expanded: new Set(), filter: 'crispr' }));
    expect(filtered.map((row) => row.id)).toEqual(['menu--research', 'menu--research--crispr']);
    expect(keyTarget(filtered, 'menu--research', 'ArrowLeft')).toEqual({ kind: 'none' });
    expect(keyTarget(filtered, 'menu--research', 'ArrowRight')).toEqual({ kind: 'focus', id: 'menu--research--crispr' });
  });

  it('does nothing for a row it does not know, and knows its keys', () => {
    expect(keyTarget(open, 'somewhere-else', 'ArrowDown')).toEqual({ kind: 'none' });
    expect(keyTarget([], 'menu--home', 'End')).toEqual({ kind: 'none' });
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].every(isTreeKey)).toBe(true);
    expect(['Enter', ' ', 'a', 'Tab', 'Escape'].some(isTreeKey)).toBe(false);
  });
});

describe("the menu of today's my-site/", () => {
  const sections = menuSections();

  it('has the sections that are shown, in the order of settings.yml, with their names', () => {
    expect(sections.map((s) => s.id)).toEqual(visibleSections().map((s) => s.id));
    expect(sections.map((s) => s.label)).toEqual(visibleSections().map((s) => s.name));
  });

  it('hangs the items under their section and the headings under About, and counts them', () => {
    for (const section of sections) {
      if (section.kind === 'items') {
        const inside = itemsIn(section.id as Parameters<typeof itemsIn>[0]);
        expect(section.leaves.map((leaf) => leaf.to)).toEqual(inside.map((item) => item.path));
        expect(section.leaves.map((leaf) => leaf.label)).toEqual(inside.map((item) => item.title));
      } else if (section.kind === 'headings') {
        expect(section.id).toBe('about');
        expect(section.leaves.map((leaf) => leaf.hash)).toEqual(pages.about.headings.map((heading) => heading.id));
        expect(section.leaves.every((leaf) => leaf.to === section.to)).toBe(true);
      } else {
        expect(section.leaves).toEqual([]);
      }
      // The number the menu shows is the number of rows under the section, which is what the content says.
      if (section.kind !== 'none') expect(section.leaves.length).toBe(visibleSections().find((s) => s.id === section.id)?.count);
    }
  });
});
