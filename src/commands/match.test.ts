import { describe, expect, it } from 'vitest';
import type { Command, CommandGroup } from './commands';
import { arrangeCommands, findCommands, highlight, matchRanges, scoreCommand } from './match';

function command(id: string, group: CommandGroup, title: string, more: Partial<Command> = {}): Command {
  return { id, group, title, run: () => undefined, ...more };
}

const ids = (commands: readonly Command[]): string[] => commands.map((c) => c.id);

describe('ranking', () => {
  const list = [
    command('extra', 'items', 'A review of chains', { keywords: 'fold' }),
    command('middle', 'actions', 'Unfold the protein'),
    command('word', 'items', 'How proteins fold'),
    command('prefix', 'proteins', 'Fold Ubiquitin'),
  ];

  it('puts a title that starts with the word first, then a word of the title, then the middle of a word, then the other details', () => {
    expect(ids(findCommands('fold', list))).toEqual(['prefix', 'word', 'middle', 'extra']);
  });

  it('wants every word, anywhere', () => {
    expect(ids(findCommands('fold ubi', list))).toEqual(['prefix']);
    expect(ids(findCommands('chains fold', list))).toEqual(['extra']);
    expect(findCommands('fold zebra', list)).toEqual([]);
  });

  it('ignores case, accents and extra spaces', () => {
    const accents = [command('go', 'items', 'Gō-model of Müller'), command('other', 'items', 'Something else')];
    expect(ids(findCommands('  GO-MODEL   muller ', accents))).toEqual(['go']);
    expect(ids(findCommands('gō', accents))).toEqual(['go']);
  });

  it('counts the detail as one of the other details', () => {
    expect(scoreCommand('1ubq', command('x', 'proteins', 'Fold Ubiquitin', { detail: '1UBQ · 76 residues' }))).toBeGreaterThan(0);
    expect(scoreCommand('1ubq', command('x', 'proteins', 'Fold Ubiquitin'))).toBe(0);
  });

  it('prefers the shorter title when two fit equally well, and keeps the given order after that', () => {
    const same = [command('long', 'actions', 'Dark theme for everything'), command('b', 'actions', 'Dark theme'), command('a', 'pages', 'Dark theme')];
    expect(ids(findCommands('dark theme', same))).toEqual(['b', 'a', 'long']);
  });

  it('gives everything back, in the order given, when nothing is typed', () => {
    expect(ids(findCommands('   ', list))).toEqual(ids(list));
  });
});

describe('what the window shows', () => {
  const list = [
    command('home', 'pages', 'Home', { suggested: true }),
    command('fold-page', 'pages', 'Notes on folding'),
    command('paper', 'items', 'A paper about how chains fold', { suggested: true }),
    command('ubq', 'proteins', 'Fold Ubiquitin', { suggested: true }),
    command('villin', 'proteins', 'Fold Villin headpiece'),
    command('unfold', 'actions', 'Unfold the protein'),
    command('dark', 'actions', 'Dark theme', { suggested: true }),
  ];

  it('shows only the suggestions before anything is typed, groups in their usual order', () => {
    const { sections, rows } = arrangeCommands('', list);
    expect(sections.map((s) => s.group)).toEqual(['pages', 'items', 'proteins', 'actions']);
    expect(ids(rows)).toEqual(['home', 'paper', 'ubq', 'dark']);
  });

  it('keeps the usual order of the groups whatever order the commands come in', () => {
    const { sections } = arrangeCommands('', [...list].reverse());
    expect(sections.map((s) => s.group)).toEqual(['pages', 'items', 'proteins', 'actions']);
  });

  it('puts the group with the best match first, and the best match on top of its group', () => {
    const { sections, rows } = arrangeCommands('fold', list);
    expect(sections.map((s) => s.group)).toEqual(['proteins', 'pages', 'items', 'actions']);
    expect(ids(rows)).toEqual(['ubq', 'villin', 'fold-page', 'paper', 'unfold']);
    expect(rows[0]).toBe(findCommands('fold', list)[0]);
  });

  it('leaves out groups with nothing in them, and shows nothing when nothing matches', () => {
    expect(arrangeCommands('dark', list).sections.map((s) => s.group)).toEqual(['actions']);
    expect(arrangeCommands('zebra', list)).toEqual({ sections: [], rows: [] });
  });

  it('lists every row exactly once, in the order of the groups', () => {
    const { sections, rows } = arrangeCommands('o', list);
    expect(rows).toEqual(sections.flatMap((s) => s.commands));
    expect(new Set(ids(rows)).size).toBe(rows.length);
  });
});

describe('marking what was typed', () => {
  const marked = (text: string, query: string): string =>
    highlight(text, query)
      .map((piece) => (piece.match ? `[${piece.text}]` : piece.text))
      .join('');

  it('marks each typed word where it first appears', () => {
    expect(marked('Fold Ubiquitin', 'fold ubi')).toBe('[Fold] [Ubi]quitin');
    expect(marked('Fold Ubiquitin', 'ubi fold')).toBe('[Fold] [Ubi]quitin');
    expect(marked('Unfold the protein', 'fold')).toBe('Un[fold] the protein');
  });

  it('finds the right letters under accents and other case', () => {
    expect(matchRanges('Gō model', 'go')).toEqual([[0, 2]]);
    expect(marked('A Gō-model of Müller', 'MULLER go')).toBe('A [Gō]-model of [Müller]');
    // "ō" written as o + a combining macron: the mark covers both.
    expect(marked('Go\u0304 model', 'go m')).toBe('[Go\u0304] [m]odel');
    // One letter that becomes two when its accent is taken apart (the "ﬁ" ligature).
    expect(marked('ﬁeld notes', 'fi')).toBe('[ﬁ]eld notes');
    expect(marked('ﬁeld notes', 'ield')).toBe('[ﬁeld] notes');
  });

  it('joins marks that touch or overlap', () => {
    expect(marked('iGEM 2025', 'ig gem')).toBe('[iGEM] 2025');
    expect(matchRanges('abcabc', 'abc bc')).toEqual([[0, 3]]);
  });

  it('marks nothing for an empty query or a word that is only in the other details', () => {
    expect(highlight('Home', '')).toEqual([{ text: 'Home', match: false }]);
    expect(highlight('Home', 'zebra')).toEqual([{ text: 'Home', match: false }]);
  });

  it('always gives the whole text back', () => {
    for (const [text, query] of [
      ['Fold Ubiquitin', 'fold ubi'],
      ['Nanosystems for breast cancer: a meta-analysis', 'meta a for'],
      ['𝔘nusual 😀 letters', 'unusual letters'],
    ]) {
      expect(highlight(text, query).map((piece) => piece.text).join('')).toBe(text);
    }
  });
});
