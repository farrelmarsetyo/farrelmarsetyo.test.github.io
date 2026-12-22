import { describe, expect, it } from 'vitest';
import { itemSearchText, matches, normalise, queryWords, rank } from './search';
import type { SiteItem } from './types';

function item(slug: string, title: string, extra: Partial<SiteItem> = {}): SiteItem {
  return {
    slug,
    file: `projects/${slug}.md`,
    section: 'research',
    type: 'project',
    title,
    date: { raw: '2025', year: 2025, sortKey: 20250000, display: '2025' },
    summary: null,
    role: null,
    authors: null,
    venue: null,
    links: [],
    image: null,
    pdbId: null,
    featured: false,
    html: '',
    path: `/research/${slug}`,
    ...extra,
  };
}

describe('search helper', () => {
  it('ignores case, accents and extra spaces', () => {
    expect(normalise('  Gō   Model ')).toBe('go model');
    expect(queryWords('  iGEM  2025 ')).toEqual(['igem', '2025']);
    expect(queryWords('   ')).toEqual([]);
  });

  it('matches when every typed word appears somewhere', () => {
    expect(matches('igem 2025', 'iGEM 2025 — Gold Medal')).toBe(true);
    expect(matches('gold igem', 'iGEM 2025 — Gold Medal')).toBe(true);
    expect(matches('igem 2024', 'iGEM 2025 — Gold Medal')).toBe(false);
    expect(matches('duchenne', 'A review', null, undefined, 'Duchenne muscular dystrophy')).toBe(true);
    expect(matches('', 'anything')).toBe(true);
  });

  it('ranks a title that starts with the query above a later word, a middle match and the extra text', () => {
    const start = rank('fold', 'Fold ubiquitin');
    const word = rank('fold', 'Start to fold');
    const middle = rank('fold', 'Unfolding');
    const extra = rank('fold', 'Villin', 'it folds fast');
    expect(start).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(middle);
    expect(middle).toBeGreaterThan(extra);
    expect(extra).toBeGreaterThan(0);
    expect(rank('fold', 'Villin', 'nothing')).toBe(0);
    expect(rank('', 'Villin')).toBeGreaterThan(0);
  });

  it('ranks an item by its title first, then by its other words (summary, authors, where it was published)', () => {
    const a = item('a', 'Nanosystems for breast cancer', { summary: 'A meta-analysis.' });
    const b = item('b', 'Duchenne muscular dystrophy', { authors: 'Marsetyo FA' });
    const c = item('c', 'Sex representation in lung cancer trials');
    const d = item('d', 'Cancer screening', { venue: 'Some journal' });
    const score = (query: string, it: SiteItem): number => rank(query, it.title, itemSearchText(it));
    // "cancer": the title that starts with it, then the shorter of the two titles that hold it, never the one without it.
    expect(score('cancer', d)).toBeGreaterThan(score('cancer', a));
    expect(score('cancer', a)).toBeGreaterThan(score('cancer', c));
    expect(score('cancer', b)).toBe(0);
    // Words that are only in the other details still find the item.
    expect(score('marsetyo', b)).toBeGreaterThan(0);
    expect(score('marsetyo', a)).toBe(0);
    expect(score('meta-analysis', a)).toBeGreaterThan(0);
    // Every typed word has to be somewhere in the same item.
    expect(score('journal cancer', d)).toBeGreaterThan(0);
    expect(score('journal cancer', a)).toBe(0);
    for (const it of [a, b, c, d]) expect(score('zebra', it)).toBe(0);
  });
});
