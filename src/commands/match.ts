/**
 * match: which commands fit what was typed into the search-and-commands
 * window, in which order they are shown, and which letters of a title to
 * mark as the match.
 * Farrel: you do not need to open this file.
 *
 * The rules are the ones of src/content/search.ts, so the menu filter, the
 * content search and this window find the same things: upper and lower case
 * and accents do not matter, and every typed word must appear somewhere.
 * A title that starts with the typed word comes first, then a title with a
 * word that starts with it, then a match in the other details.
 *
 *   findCommands('fold ubi', commands)       matching commands, best first
 *   arrangeCommands('fold ubi', commands)    the same, under their group headings
 *   matchRanges('Gō model', 'go')            [[0, 2]]: mark the letters 0 and 1
 */
import { queryWords, rank } from '../content/search';
import type { Command, CommandGroup } from './commands';

/** The order of the groups when nothing is typed, and the tie-break when something is. */
export const GROUP_ORDER: readonly CommandGroup[] = ['pages', 'items', 'proteins', 'actions'];

/** How well a command fits the query. 0 = it does not. */
export function scoreCommand(query: string, command: Command): number {
  return rank(query, command.title, `${command.keywords ?? ''} ${command.detail ?? ''}`);
}

interface Scored {
  command: Command;
  index: number;
  score: number;
}

function scored(query: string, commands: readonly Command[]): Scored[] {
  return commands
    .map((command, index) => ({ command, index, score: scoreCommand(query, command) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

/** The commands that match what was typed, best first. Nothing typed: all of them, in the order given. */
export function findCommands(query: string, commands: readonly Command[]): Command[] {
  if (queryWords(query).length === 0) return [...commands];
  return scored(query, commands).map((entry) => entry.command);
}

export interface CommandSection {
  group: CommandGroup;
  commands: Command[];
}

export interface ArrangedCommands {
  /** The groups from top to bottom. A group with nothing in it is left out. */
  sections: CommandSection[];
  /** Every row from top to bottom: rows[0] is the row that Enter runs first. */
  rows: Command[];
}

/**
 * What the window shows.
 * Nothing typed: the short list of suggestions, groups in their usual order.
 * Something typed: every match, still under its group heading. The group
 * that holds the best match comes first and each group has its best match on
 * top, so the first row is always the best match of all.
 */
export function arrangeCommands(query: string, commands: readonly Command[]): ArrangedCommands {
  const byGroup = new Map<CommandGroup, Command[]>();
  const order: CommandGroup[] = [];
  const add = (command: Command): void => {
    const list = byGroup.get(command.group);
    if (list) list.push(command);
    else {
      byGroup.set(command.group, [command]);
      order.push(command.group);
    }
  };

  if (queryWords(query).length === 0) {
    for (const command of commands) if (command.suggested) add(command);
    order.sort((a, b) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b));
  } else {
    // Best first, so a group appears at the moment its best member does.
    for (const entry of scored(query, commands)) add(entry.command);
  }

  const sections = order.map((group) => ({ group, commands: byGroup.get(group) ?? [] }));
  return { sections, rows: sections.flatMap((section) => section.commands) };
}

// Marking the typed letters in a title is done by src/content/search.ts (highlight, matchRanges),
// the same code the menu filter uses.
export { highlight, matchRanges } from '../content/search';
export type { TextPiece } from '../content/search';
