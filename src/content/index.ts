// Everything Farrel wrote in my-site/, ready for the app to show.
//
// Safe to change: nothing here needs changing to edit the site. To change
// text, labels, colours or the menu, edit the files in my-site/.
//
// Usage in a part:
//     import { site, wording, itemsIn, fill } from '../../content';
//     fill(wording.palette.foldProtein, { protein: 'Villin headpiece' })

import data from 'virtual:site-content';
import { fillLabel } from './fill';
import type {
  ItemSectionId,
  ItemType,
  MenuSection,
  SectionId,
  SiteContent,
  SiteItem,
  Wording,
} from './types';

export * from './types';

/** The whole content object. */
export const site: SiteContent = data;

export const settings = site.settings;
export const wording: Wording = site.wording;
export const items = site.items;
export const pages = site.pages;

const bySlug = new Map<string, SiteItem>(site.items.map((item) => [item.slug, item]));

/** The item with this slug (its file name without .md), if it is on the site. */
export function itemBySlug(slug: string): SiteItem | undefined {
  return bySlug.get(slug);
}

/** The item at this route, e.g. "/igem/igem-2025". */
export function itemByPath(path: string): SiteItem | undefined {
  const clean = path.replace(/\/+$/, '');
  return site.items.find((item) => item.path === clean);
}

/** The items of one menu section, newest first. */
export function itemsIn(section: ItemSectionId): SiteItem[] {
  return site.items.filter((item) => item.section === section);
}

/** The menu sections to show, in menu order. */
export function visibleSections(): MenuSection[] {
  return site.settings.menu.filter((section) => section.visible);
}

const shownSections = new Set<string>(visibleSections().map((section) => section.id));

/**
 * Every item a visitor can reach, newest first: the items of the sections
 * that are shown in the menu. Use this (not `items`) for lists, search and
 * the command palette, so that "show: no" hides a section everywhere.
 */
export function visibleItems(): SiteItem[] {
  return site.items.filter((item) => shownSections.has(item.section));
}

/** The featured items, in the order chosen in settings.yml (only those in a section that is shown). */
export function featuredItems(): SiteItem[] {
  return site.featured.flatMap((slug) => bySlug.get(slug) ?? []).filter((item) => shownSections.has(item.section));
}

/** One menu section by id, shown or not. */
export function section(id: SectionId): MenuSection | undefined {
  return site.settings.menu.find((s) => s.id === id);
}

/**
 * Fills the {curly} words of a label:
 *     fill('Fold {protein}', { protein: 'Ubiquitin' })  ->  'Fold Ubiquitin'
 * A word with no value is left as it is.
 */
export const fill = fillLabel;

/** The name of a kind of item as a card shows it ("iGEM project"), from wording.yml. */
export function typeName(type: ItemType): string {
  return site.wording.types[type];
}

/** The bundled proteins by PDB id, and the label of wording.yml (group "proteins") that names each. */
const PROTEIN_LABELS: Readonly<Record<string, keyof Wording['proteins']>> = {
  '1L2Y': 'trpCage',
  '1YRF': 'villin',
  '1PGB': 'proteinG',
  '1UBQ': 'ubiquitin',
};

/**
 * The everyday name of a protein, from wording.yml: proteinName('1UBQ') -> "Ubiquitin".
 * A PDB id the wording does not know gets `fallback` (the name in the structure file).
 */
export function proteinName(pdbId: string, fallback: string = pdbId): string {
  const label = PROTEIN_LABELS[pdbId.toUpperCase()];
  return label === undefined ? fallback : site.wording.proteins[label];
}

/** Every protein the wording names: { '1UBQ': 'Ubiquitin', ... }. */
export function proteinNames(): Record<string, string> {
  return Object.fromEntries(Object.entries(PROTEIN_LABELS).map(([id, label]) => [id, site.wording.proteins[label]]));
}

/** "1 item" or "3 items", from wording.yml. */
export function countLabel(count: number): string {
  const { countOne, countMany } = site.wording.content;
  return fill(count === 1 ? countOne : countMany, { count });
}

/** The small grey line of a card: "iGEM project · October 2025", from wording.yml. */
export function metaLine(item: SiteItem): string {
  return fill(site.wording.content.metaLine, { type: typeName(item.type), date: item.date.display });
}

/** The name of the section an item belongs to, as the menu shows it. */
export function sectionName(id: SectionId): string {
  return section(id)?.name ?? '';
}

export { highlight, htmlToText, itemSearchText, matchRanges, matches, normalise, pageSearchText, queryWords, rank } from './search';
export type { TextPiece } from './search';
