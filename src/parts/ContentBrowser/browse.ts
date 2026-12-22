/**
 * browse: the sums behind the list of cards (ContentBrowser.tsx): which items
 * a search finds, in which order they are shown, and how many each category
 * holds. No look, no labels.
 * Farrel: you do not need to open this file. The words are in
 * my-site/wording.yml (content).
 */
import { matches } from '../../content/search';
import type { ItemSectionId, SiteItem } from '../../content/types';

/** The three ways to order a list. */
export const ORDERS = ['newest', 'oldest', 'az'] as const;
export type Order = (typeof ORDERS)[number];

export function isOrder(value: string): value is Order {
  return (ORDERS as readonly string[]).includes(value);
}

/** The items in which every typed word occurs (capitals and accents do not matter). The order is kept. */
export function filterItems(list: readonly SiteItem[], query: string, textOf: (item: SiteItem) => string): SiteItem[] {
  if (query.trim() === '') return [...list];
  return list.filter((item) => matches(query, item.title, textOf(item)));
}

const byTitle = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** A new list in the chosen order. Items of the same date, or with the same title, keep the order they came in. */
export function orderItems(list: readonly SiteItem[], order: Order): SiteItem[] {
  const indexed = list.map((item, index) => ({ item, index }));
  indexed.sort((a, b) => {
    const difference =
      order === 'newest'
        ? b.item.date.sortKey - a.item.date.sortKey
        : order === 'oldest'
          ? a.item.date.sortKey - b.item.date.sortKey
          : byTitle.compare(a.item.title, b.item.title);
    return difference || a.index - b.index;
  });
  return indexed.map((entry) => entry.item);
}

/** The list without the items that are already shown as featured cards above it. The order is kept. */
export function withoutFeatured(list: readonly SiteItem[], featured: readonly SiteItem[]): SiteItem[] {
  if (featured.length === 0) return [...list];
  const shown = new Set(featured.map((item) => item.slug));
  return list.filter((item) => !shown.has(item.slug));
}

/** How many of these items each section holds. */
export function countBySection(list: readonly SiteItem[]): Map<ItemSectionId, number> {
  const counts = new Map<ItemSectionId, number>();
  for (const item of list) counts.set(item.section, (counts.get(item.section) ?? 0) + 1);
  return counts;
}

/** How the visitor got to the list: the kinds of src/routing/router.ts. */
export type ArrivalKind = 'load' | 'push' | 'replace' | 'pop';

/**
 * What the search field holds after the visitor has moved to a list.
 *  - Back or Forward in the browser: what was typed is still there.
 *  - A press on one of the categories under the field: still there too (the
 *    numbers next to the categories count the matches in each).
 *  - Anything else (the menu, the search window, a link in a text, a fresh
 *    visit): an empty field, so the list is whole.
 */
export function queryAfterNavigation(typed: string, kind: ArrivalKind, fromCategory: boolean): string {
  return kind === 'pop' || fromCategory ? typed : '';
}
