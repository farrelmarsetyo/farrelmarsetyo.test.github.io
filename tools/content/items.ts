// Reads one content file: the details between the --- lines at the top, then
// the text. Used for projects, publications, talks, awards and the pages.

import { ITEM_TYPES } from '../../src/content/types.ts';
import { parsePdbId, pickPdbId } from '../../src/viewer/pdbId.ts';
import type { ItemDate, ItemType, SiteLink } from '../../src/content/types.ts';
import { parseDate } from './dates.ts';
import type { Wording } from './defaults.ts';
import type { MessageList } from './messages.ts';
import { TODO_CAPITALS_HELP, andList, didYouMean, hasTodo, isOnlyTodo, looksLikeTodo } from './text.ts';
import { LINK_HELP, linkTrouble, linksAsText, toLink, toYesNo } from './values.ts';
import { curlyQuoted, curlyQuotesHelp, hashHelp, readYaml, trailingNoteHelp, trailingNotes } from './yamlRead.ts';
import type { YEntry, YMap } from './yamlRead.ts';

export const ITEM_FIELDS = [
  'title',
  'type',
  'date',
  'summary',
  'role',
  'authors',
  'venue',
  'links',
  'image',
  'pdbId',
  'featured',
] as const;

export const PAGE_FIELDS = ['title'] as const;

export type SplitFile =
  | {
      ok: true;
      details: string;
      detailsFirstLine: number;
      body: string;
      bodyFirstLine: number;
    }
  | { ok: false; line?: number; text: string };

/** Separates the details block from the text below it. */
export function splitFile(sourceText: string): SplitFile {
  const lines = sourceText.replace(/^\uFEFF/, '').split(/\r?\n/);
  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  if (start >= lines.length) {
    return {
      ok: false,
      line: 1,
      text:
        'this file is empty. Open a file of the same kind in the _templates folder, copy everything in it, and paste it here. If the file was made by accident, delete it (open it, press the three dots at the top right, then "Delete file").',
    };
  }
  if (!/^-{3,}\s*$/.test(lines[start])) {
    return {
      ok: false,
      line: 1,
      text:
        'this file doesn\'t start with its details. The very first line has to be three dashes (---), then lines such as title, type and date, then another line of three dashes. Copy the top of a file in the _templates folder.',
    };
  }
  let end = start + 1;
  while (end < lines.length && !/^-{3,}\s*$/.test(lines[end])) end++;
  if (end >= lines.length) {
    return {
      ok: false,
      line: start + 1,
      text:
        `the details at the top start with --- on line ${start + 1} but never end. Add a line with just three dashes (---) after the last detail, before the text starts.`,
    };
  }
  return {
    ok: true,
    details: lines.slice(start + 1, end).join('\n'),
    detailsFirstLine: start + 2,
    body: lines.slice(end + 1).join('\n'),
    bodyFirstLine: end + 2,
  };
}

/**
 * A second block of details further down the text: a template pasted twice,
 * or two items in one file. Returns the line (counting from 0 within the
 * text) where it starts, or null.
 */
export function secondDetailsBlock(body: string): number | null {
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^-{3,}\s*$/.test(lines[i])) continue;
    let end = i + 1;
    let named = 0;
    while (end < lines.length && !/^-{3,}\s*$/.test(lines[end])) {
      if (/^(title|type|date)\s*:/i.test(lines[end])) named++;
      end++;
    }
    if (end < lines.length && named >= 2) return i;
  }
  return null;
}

export type DetailsResult = { ok: true; map: YMap | null } | { ok: false };

/** Reads the details block. Reports a problem as an error and returns ok: false. */
export function readDetails(split: Extract<SplitFile, { ok: true }>, msgs: MessageList): DetailsResult {
  const parsed = readYaml(split.details, split.detailsFirstLine);
  if (!parsed.ok) {
    msgs.error(parsed.problem.text, parsed.problem.line);
    return { ok: false };
  }
  // "type: igem # keep": the note is part of the value. Said before the message about the value itself.
  for (const found of trailingNotes(parsed.root)) msgs.warning(trailingNoteHelp(found), found.line);
  for (const found of curlyQuoted(parsed.root)) msgs.warning(curlyQuotesHelp(found), found.line);
  if (parsed.root === null) return { ok: true, map: null };
  if (parsed.root.kind !== 'map') {
    msgs.error(
      'the details at the top should be lines made of a name, a colon, a space and a value, such as  title: My project  . Copy the top of a file in the _templates folder.',
      split.detailsFirstLine,
    );
    return { ok: false };
  }
  return { ok: true, map: parsed.root };
}

/**
 * Sorts the lines of a details block by name. Unknown names get a warning with
 * a suggestion; a name written twice gets a warning and the later one wins.
 */
export function knownEntries<T extends string>(
  map: YMap | null,
  names: readonly T[],
  msgs: MessageList,
  sourceLines: string[],
): Map<T, YEntry> {
  const out = new Map<T, YEntry>();
  if (!map) return out;
  for (const entry of map.entries) {
    const name = names.find((n) => n.toLowerCase() === entry.key.toLowerCase());
    if (!name) {
      let hint = didYouMean(entry.key, names);
      if ((names as readonly string[]).includes('links')) {
        let above = entry.line - 2;
        while (above >= 0 && /^\s*(#.*)?$/.test(sourceLines[above])) above--;
        const aboveText = above >= 0 ? sourceLines[above] : '';
        // Straight under "links:" it is a link that lost its two spaces, whatever its name looks like.
        const underLinks = /^links:\s*$/.test(aboveText);
        if (underLinks || (hint === '' && /^\s+\S/.test(aboveText))) {
          hint = ' If it is one of the links, put two spaces at the start of the line so it sits under "links".';
        }
      }
      msgs.warning(
        `I don't know a detail called "${entry.key}", so I'm ignoring it.${hint} The details I know are ${andList(names)}.`,
        entry.line,
      );
      continue;
    }
    const earlier = out.get(name);
    if (earlier) {
      msgs.warning(
        `"${name}" is written twice (also on line ${earlier.line}). I'm using this one; delete the other.`,
        entry.line,
      );
    }
    out.set(name, entry);
  }
  return out;
}

export type TextField =
  | { state: 'ok'; value: string; line: number }
  | { state: 'missing' }
  | { state: 'todo'; line: number }
  | { state: 'bad'; line: number };

/** One line of text from the details block. */
export function textField(
  entries: Map<string, YEntry>,
  name: string,
  msgs: MessageList,
  level: 'error' | 'warning',
): TextField {
  const entry = entries.get(name);
  if (!entry) return { state: 'missing' };
  if (entry.value.kind !== 'text') {
    const found = entry.value.kind === 'list' ? 'a list' : 'a group of lines';
    const text = `"${name}" should be one line of text, but I found ${found}. If the text starts with [ or { or has lines under it, put it on one line in double quotes.`;
    if (level === 'error') msgs.error(text, entry.line);
    else msgs.warning(`${text} Leaving it off for now.`, entry.line);
    return { state: 'bad', line: entry.line };
  }
  const value = entry.value.value.replace(/\s*\n\s*/g, ' ').trim();
  if (value === '' && entry.value.lostToHash !== undefined) {
    const text = hashHelp(name, entry.value.lostToHash);
    if (level === 'error') msgs.error(text, entry.line);
    else msgs.warning(`${text}  Leaving it off for now.`, entry.line);
    return { state: 'bad', line: entry.line };
  }
  if (value === '') return { state: 'missing' };
  if (hasTodo(value)) return { state: 'todo', line: entry.line };
  if (looksLikeTodo(value)) {
    msgs.warning(`"${name}" starts with "${value.slice(0, 5).trim()}" and is shown on the site as written. ${TODO_CAPITALS_HELP}`, entry.line);
  }
  return { state: 'ok', value, line: entry.line };
}

/** An item as read from its file, before its picture is resized and its text rendered. */
export interface DraftItem {
  file: string;
  slug: string;
  title: string;
  type: ItemType;
  date: ItemDate;
  summary: string | null;
  role: string | null;
  authors: string | null;
  venue: string | null;
  links: SiteLink[];
  image: { name: string; line: number } | null;
  pdbId: string | null;
  featured: boolean;
  /** The line of "featured:" in the file, when it has one. */
  featuredLine?: number;
  body: string;
  bodyFirstLine: number;
}

export type ItemResult =
  | { state: 'ready'; item: DraftItem }
  /** Title or date still says TODO: left off the site, not a mistake. */
  | { state: 'hidden' }
  /** Something has to be fixed first (already reported as an error). */
  | { state: 'broken' };

export interface ItemContext {
  wording: Wording;
  base: string;
  fileExists: (name: string) => boolean;
  /** The names of the files in my-site/files, for "did you mean". */
  fileNames?: readonly string[];
}

export function readItem(
  file: string,
  slug: string,
  source: string,
  msgs: MessageList,
  ctx: ItemContext,
): ItemResult {
  const split = splitFile(source);
  if (!split.ok) {
    msgs.error(split.text, split.line);
    return { state: 'broken' };
  }
  const details = readDetails(split, msgs);
  if (!details.ok) return { state: 'broken' };

  // One file is one item. A second block of details (a template pasted twice)
  // would be shown as text, "title: ..." and all: leave it off and say so.
  let body = split.body;
  const second = secondDetailsBlock(body);
  if (second !== null) {
    msgs.warning(
      `a second block of details (--- lines with title, type and date between them) starts here. One file holds one item, so I read only the first block, and everything from this line down is left off the page. If it is a second item, move it into a file of its own; if it was pasted by accident, delete it.`,
      split.bodyFirstLine + second,
    );
    body = body.split(/\r?\n/).slice(0, second).join('\n');
  }

  const sourceLines = source.split(/\r?\n/);
  const entries = knownEntries(details.map, ITEM_FIELDS, msgs, sourceLines) as Map<string, YEntry>;

  let broken = false;
  const todoFields: string[] = [];
  const pendingTodos: { field: string; text: string; line: number }[] = [];
  const fieldTodo = (field: string, line: number, consequence: string) => {
    todoFields.push(field);
    pendingTodos.push({ field, line, text: `"${field}" still says TODO, so ${consequence}.` });
  };

  // ---- the three details every item needs ---------------------------------

  const needs: string[] = []; // required details that still say TODO
  const absent: string[] = []; // required details that are not there at all

  const titleField = textField(entries, 'title', msgs, 'error');
  let title = '';
  if (titleField.state === 'ok') title = titleField.value;
  else if (titleField.state === 'todo') needs.push('title');
  else if (titleField.state === 'missing') absent.push('title');
  else broken = true;

  const typeField = textField(entries, 'type', msgs, 'error');
  let type: ItemType | null = null;
  if (typeField.state === 'ok') {
    const typed = typeField.value.toLowerCase();
    if ((ITEM_TYPES as readonly string[]).includes(typed)) {
      type = typed as ItemType;
    } else {
      msgs.error(
        `the type "${typeField.value}" isn't one I know.${didYouMean(typed, ITEM_TYPES)} The type decides the menu section and has to be one of: ${ITEM_TYPES.join(', ')}.`,
        typeField.line,
      );
      broken = true;
    }
  } else if (typeField.state === 'todo') needs.push('type');
  else if (typeField.state === 'missing') absent.push('type');
  else broken = true;

  const dateField = textField(entries, 'date', msgs, 'error');
  let date: ItemDate | null = null;
  if (dateField.state === 'ok') {
    const parsed = parseDate(dateField.value, ctx.wording);
    if (parsed.ok) date = parsed.date;
    else {
      msgs.error(parsed.problem, dateField.line);
      broken = true;
    }
  } else if (dateField.state === 'todo') needs.push('date');
  else if (dateField.state === 'missing') absent.push('date');
  else broken = true;

  // ---- the optional details -----------------------------------------------

  const optional = (name: 'summary' | 'role' | 'authors' | 'venue'): string | null => {
    const entry = entries.get(name);
    if (name === 'authors' && entry && entry.value.kind === 'list') {
      // A list of names is fine too: join it with commas.
      const names = entry.value.items.flatMap((i) => (i.kind === 'text' && i.value !== '' ? [i.value] : []));
      if (names.some(hasTodo)) {
        fieldTodo(name, entry.line, 'it is left off the page');
        return null;
      }
      return names.length > 0 ? names.join(', ') : null;
    }
    const field = textField(entries, name, msgs, 'warning');
    if (field.state === 'ok') return field.value;
    if (field.state === 'todo') fieldTodo(name, field.line, 'it is left off the page');
    return null;
  };

  const summary = optional('summary');
  const role = optional('role');
  const authors = optional('authors');
  const venue = optional('venue');

  let image: DraftItem['image'] = null;
  const imageField = textField(entries, 'image', msgs, 'warning');
  if (imageField.state === 'ok') image = { name: imageField.value, line: imageField.line };
  else if (imageField.state === 'todo') fieldTodo('image', imageField.line, 'the item has no picture yet');

  let pdbId: string | null = null;
  const pdbField = textField(entries, 'pdbId', msgs, 'warning');
  if (pdbField.state === 'ok') {
    // The same rule as the molecule viewer's own id field (src/viewer/pdbId.ts).
    const entry = parsePdbId(pdbField.value);
    if (entry) pdbId = entry.id;
    else {
      const button = ctx.wording.content.showStructure;
      // The address of the entry's page, or the name of its file, was pasted: the id can be read from it.
      const meant = pickPdbId(pdbField.value);
      msgs.warning(
        meant
          ? `the pdbId "${pdbField.value}" is more than the id. Write only the id: pdbId: ${meant.id}. Leaving the "${button}" button off for now.`
          : `the pdbId "${pdbField.value}" isn't a PDB id. A PDB id has exactly 4 characters, a digit followed by three letters or digits, like 1UBQ. Leaving the "${button}" button off for now.`,
        pdbField.line,
      );
    }
  } else if (pdbField.state === 'todo') fieldTodo('pdbId', pdbField.line, 'the item has no structure to show yet');

  let featured = false;
  const featuredEntry = entries.get('featured');
  if (featuredEntry) {
    const raw = featuredEntry.value.kind === 'text' ? featuredEntry.value.value : null;
    if (raw !== null && hasTodo(raw)) fieldTodo('featured', featuredEntry.line, 'the item is not featured');
    else if (raw !== '') {
      const value = raw === null ? null : toYesNo(raw);
      if (value === null) {
        msgs.warning(
          `"featured" is ${raw === null ? 'not a single word' : `"${raw}"`}, but it has to be yes or no. Using no for now.`,
          featuredEntry.line,
        );
      } else featured = value;
    }
  }

  const links: SiteLink[] = [];
  const linksEntry = entries.get('links');
  if (linksEntry) {
    const value = linksEntry.value;
    if (value.kind === 'text') {
      // Only "links: TODO" is a placeholder; a text with TODO somewhere in it is a group that went wrong.
      if (isOnlyTodo(value.value)) fieldTodo('links', linksEntry.line, 'no links are shown');
      else if (value.value !== '') {
        msgs.warning(linksAsText(value, 'Paper: https://doi.org/...'), linksEntry.line);
      }
    } else if (value.kind === 'list') {
      msgs.warning(
        'the lines under "links" start with a dash, but each link is written as a word, a colon and an address, like this:  Paper: https://doi.org/...  . Remove the dashes.',
        linksEntry.line,
      );
    } else {
      for (const entry of value.entries) {
        if (entry.key === '') continue;
        const twin = value.entries.find((e) => e !== entry && e.key === entry.key && e.line < entry.line);
        if (twin) {
          msgs.warning(`there are two links called "${entry.key}" (also on line ${twin.line}), and both are shown. Give one of them another name, or delete it.`, entry.line);
        }
        if (entry.value.kind !== 'text') {
          msgs.warning(
            `the link "${entry.key}" should be one address on the same line. ${LINK_HELP}`,
            entry.line,
          );
          continue;
        }
        const address = entry.value.value;
        if (hasTodo(address)) {
          todoFields.push(`links: ${entry.key}`);
          pendingTodos.push({
            field: `links: ${entry.key}`,
            line: entry.line,
            text: `the link "${entry.key}" still says TODO, so it is not shown.`,
          });
          continue;
        }
        if (address === '') {
          msgs.warning(
            `the link "${entry.key}" has no address, so it is not shown. Add the address after the colon, or delete the line.`,
            entry.line,
          );
          continue;
        }
        const link = toLink(entry.key, address, ctx.base, ctx.fileExists);
        if (!link) {
          msgs.warning(linkTrouble(entry.key, address, ctx.fileNames), entry.line);
          continue;
        }
        links.push(link);
      }
    }
  }

  // ---- hidden, broken or ready --------------------------------------------

  if (needs.length > 0) {
    // Still a draft: say so once, and list everything that is waiting.
    const waiting = [...needs, ...absent];
    const others = todoFields.filter((f) => !waiting.includes(f));
    const bodyTodo = hasTodo(body);
    const rest = [...others, ...(bodyTodo ? ['the text'] : [])];
    msgs.todo(
      andList(waiting),
      `this item is hidden until ${andList(waiting.map((w) => `"${w}"`))} ${waiting.length === 1 ? 'is' : 'are'} filled in.` +
        (rest.length > 0 ? ` Also still TODO: ${rest.join(', ')}.` : ''),
      (entries.get(needs[0]) ?? { line: split.detailsFirstLine }).line,
    );
    return { state: 'hidden' };
  }

  for (const name of absent) {
    broken = true;
    const where = 'between the two --- lines at the top';
    if (name === 'title') {
      msgs.error(`there is no title. Add a line like this ${where}: title: The name of the project`, entries.get('title')?.line ?? split.detailsFirstLine - 1);
    } else if (name === 'type') {
      msgs.error(
        `there is no type, so I don't know which menu section this belongs to. Add a line like this ${where}: type: project  (allowed: ${ITEM_TYPES.join(', ')}).`,
        entries.get('type')?.line ?? split.detailsFirstLine - 1,
      );
    } else {
      msgs.error(
        `there is no date. Add a line like this ${where}: date: 2025-10-25 (or 2025-10, or just 2025).`,
        entries.get('date')?.line ?? split.detailsFirstLine - 1,
      );
    }
  }

  for (const todo of pendingTodos) msgs.todo(todo.field, todo.text, todo.line);

  if (broken || type === null || date === null) return { state: 'broken' };

  return {
    state: 'ready',
    item: {
      file,
      slug,
      title,
      type,
      date,
      summary,
      role,
      authors,
      venue,
      links,
      image,
      pdbId,
      featured,
      featuredLine: featuredEntry?.line,
      body,
      bodyFirstLine: split.bodyFirstLine,
    },
  };
}
