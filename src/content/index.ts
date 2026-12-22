// Everything Farrel wrote in my-site/, ready for the app to show.
//
// Safe to change: nothing here needs changing to edit the site. To change
// text, labels, colours or the menu, edit the files in my-site/.
//
// Usage in a part:
//     import { site, wording, itemsIn, fill } from '../../content';
//     fill(wording.palette.foldProtein, { protein: 'Villin headpiece' })

import data from 'virtual:site-content';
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

/** The featured items, in the order chosen in settings.yml. */
export function featuredItems(): SiteItem[] {
  return site.featured.flatMap((slug) => bySlug.get(slug) ?? []);
}

/** The menu sections to show, in menu order. */
export function visibleSections(): MenuSection[] {
  return site.settings.menu.filter((section) => section.visible);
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
export function fill(label: string, values: Record<string, string | number> = {}): string {
  return label.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : whole,
  );
}

/** "Project" or "Projects", from wording.yml. */
export function typeName(type: ItemType, count = 1): string {
  const names = site.wording.types;
  const one: Record<ItemType, string> = {
    project: names.projectOne,
    igem: names.igemOne,
    publication: names.publicationOne,
    talk: names.talkOne,
    award: names.awardOne,
  };
  const many: Record<ItemType, string> = {
    project: names.projectMany,
    igem: names.igemMany,
    publication: names.publicationMany,
    talk: names.talkMany,
    award: names.awardMany,
  };
  return count === 1 ? one[type] : many[type];
}

/** "1 item" or "3 items", from wording.yml. */
export function countLabel(count: number): string {
  const { countOne, countMany } = site.wording.content;
  return fill(count === 1 ? countOne : countMany, { count });
}
