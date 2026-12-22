import { describe, expect, it } from 'vitest';
import { testDate, testItem } from '../RightColumn/testItems';
import { htmlToText, itemSearchText } from '../../content/search';
import { countBySection, filterItems, isOrder, orderItems, queryAfterNavigation, withoutFeatured } from './browse';

const items = [
  testItem({ slug: 'c', title: 'Crispr screen', date: testDate(2025, 10, 25), summary: 'Knock-outs in muscle cells', html: '<p>We used <em>Gō</em> models &amp; gels.</p>' }),
  testItem({ slug: 'a', title: 'apple genome', date: testDate(2023), section: 'igem', type: 'igem', role: 'Wet Lab Leader' }),
  testItem({ slug: 'b', title: 'Breast cancer nanosystems', date: testDate(2024, 3), section: 'publications', type: 'publication', authors: 'Example A, Marsetyo F', venue: 'Journal of Tests' }),
  testItem({ slug: 'd', title: 'Paper 10', date: testDate(2024, 3), section: 'publications', type: 'publication' }),
  testItem({ slug: 'e', title: 'Paper 9', date: testDate(2022), section: 'publications', type: 'publication', pdbId: '1UBQ' }),
];
const textOf = (item: (typeof items)[number]): string => itemSearchText(item, item.type === 'igem' ? 'iGEM project' : item.type === 'publication' ? 'Publication' : 'Project');
const slugs = (list: typeof items): string => list.map((item) => item.slug).join('');

describe('htmlToText', () => {
  it('keeps the words and drops the tags', () => {
    expect(htmlToText('<p>Go <em>model</em></p><ul><li>one</li><li>two</li></ul>')).toBe('Go model one two');
  });
  it('turns the usual entities back into characters', () => {
    expect(htmlToText('gels &amp; blots &lt;3 &quot;x&quot; &#39;y&#39; &#x41;&nbsp;B')).toBe('gels & blots <3 "x" \'y\' A B');
  });
  it('is empty for an empty text', () => {
    expect(htmlToText('')).toBe('');
  });
});

describe('searching the cards', () => {
  it('finds nothing to filter with an empty search', () => {
    expect(slugs(filterItems(items, '  ', textOf))).toBe('cabde');
  });
  it('looks in the title, whatever the capitals', () => {
    expect(slugs(filterItems(items, 'CRISPR', textOf))).toBe('c');
  });
  it('looks in summary, role, authors and where it was published', () => {
    expect(slugs(filterItems(items, 'muscle', textOf))).toBe('c');
    expect(slugs(filterItems(items, 'wet lab', textOf))).toBe('a');
    expect(slugs(filterItems(items, 'marsetyo', textOf))).toBe('b');
    expect(slugs(filterItems(items, 'journal tests', textOf))).toBe('b');
  });
  it('looks in the kind of item as the site names it', () => {
    expect(slugs(filterItems(items, 'publication', textOf))).toBe('bde');
    expect(slugs(filterItems(items, 'igem project', textOf))).toBe('a');
  });
  it('looks in the text of the page, without accents and without the tags', () => {
    expect(slugs(filterItems(items, 'go models', textOf))).toBe('c');
    expect(slugs(filterItems(items, 'em', textOf))).not.toContain('c');
  });
  it('looks in the PDB id and the date', () => {
    expect(slugs(filterItems(items, '1ubq', textOf))).toBe('e');
    expect(slugs(filterItems(items, '2023', textOf))).toBe('a');
  });
  it('wants every typed word', () => {
    expect(slugs(filterItems(items, 'crispr apple', textOf))).toBe('');
  });
});

describe('ordering the cards', () => {
  it('newest first; the same date keeps the order given', () => {
    expect(slugs(orderItems(items, 'newest'))).toBe('cbdae');
  });
  it('oldest first; the same date keeps the order given', () => {
    expect(slugs(orderItems(items, 'oldest'))).toBe('eabdc');
  });
  it('A to Z ignores capitals and reads numbers as numbers', () => {
    expect(slugs(orderItems(items, 'az'))).toBe('abced');
  });
  it('does not change the list it was given', () => {
    const before = slugs(items);
    orderItems(items, 'az');
    expect(slugs(items)).toBe(before);
  });
  it('knows its own three orders', () => {
    expect(isOrder('oldest')).toBe(true);
    expect(isOrder('random')).toBe(false);
  });
});

describe('the list under the featured cards', () => {
  it('leaves out the items that are already featured, and keeps the order', () => {
    expect(slugs(withoutFeatured(items, [items[1], items[3]]))).toBe('cbe');
  });
  it('is the whole list when nothing is featured', () => {
    expect(slugs(withoutFeatured(items, []))).toBe('cabde');
  });
  it('is empty when every item is featured', () => {
    expect(withoutFeatured(items, items)).toEqual([]);
  });
});

describe('counting per category', () => {
  it('counts the items of each section', () => {
    const counts = countBySection(items);
    expect(counts.get('research')).toBe(1);
    expect(counts.get('igem')).toBe(1);
    expect(counts.get('publications')).toBe(3);
    expect(counts.get('talks-and-awards')).toBeUndefined();
  });
});

describe('what the search field holds after moving to a list', () => {
  it('keeps what was typed after Back or Forward', () => {
    expect(queryAfterNavigation('cancer', 'pop', false)).toBe('cancer');
  });
  it('keeps it when a category under the field was pressed', () => {
    expect(queryAfterNavigation('cancer', 'push', true)).toBe('cancer');
  });
  it('is empty after the menu, the search window, a link or a fresh visit', () => {
    expect(queryAfterNavigation('cancer', 'push', false)).toBe('');
    expect(queryAfterNavigation('cancer', 'replace', false)).toBe('');
    expect(queryAfterNavigation('cancer', 'load', false)).toBe('');
  });
});
