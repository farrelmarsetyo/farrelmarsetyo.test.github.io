// Reads the "name: value" files (settings.yml, wording.yml and the details at
// the top of each content file).
//
// Two things make this different from calling the yaml library directly:
//  1. Every value stays text. "yes", "2025" and "2025-10-25" are not silently
//     turned into true, a number or a date; the loader decides what they mean.
//  2. When the file cannot be read, the problem is explained in plain words
//     (tabs, spaces that do not line up, a colon inside a value, a quote that
//     never closes) instead of the library's own wording.
//  3. A # in the middle of a value is part of the value ("Project #1 results").
//     Only a line that starts with # is a note. (A value that starts with #
//     and has no quotes is still lost; it is handed on as `lostToHash` so the
//     loader can say so.) A value followed by " # words" is kept whole too,
//     but that is how a note is usually written, so it is handed on as
//     `trailingNote` and the loader asks which of the two was meant.

import { LineCounter, isAlias, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { Node, Scalar } from 'yaml';

export interface YText {
  kind: 'text';
  value: string;
  line: number;
  /**
   * Set when the value is empty because it started with a # and had no quotes
   * around it: what was typed, "#" included. The whole value was read as a note.
   */
  lostToHash?: string;
  /**
   * Set when a value without quotes has " # " in it ("iGEM # competition"):
   * the part after the #. It is kept as part of the value, but it was
   * probably meant as a note. See trailingNotes().
   */
  trailingNote?: string;
  /**
   * Set when a value without straight quotes was wrapped in curly ones
   * (“like this”, as Word and phones type them): they are taken off, and the
   * loader says so. See curlyQuoted().
   */
  curlyQuotes?: true;
  /**
   * Set when the value was written with a > or a | after the colon: a text
   * that runs over the lines below it.
   */
  block?: true;
}
export interface YEntry {
  key: string;
  /** Line of the name (the part before the colon). */
  line: number;
  value: YValue;
}
export interface YMap {
  kind: 'map';
  line: number;
  entries: YEntry[];
}
export interface YList {
  kind: 'list';
  line: number;
  items: YValue[];
}
export type YValue = YText | YMap | YList;

export interface YamlProblem {
  line: number;
  text: string;
}

export type YamlResult =
  | { ok: true; root: YValue | null }
  | { ok: false; problem: YamlProblem };

/**
 * Reads a block of YAML.
 * `firstLine` is the line number, in the real file, of the block's first line
 * (1 for a whole file; more for the details block of a content file).
 */
export interface ReadYamlOptions {
  /**
   * How a message names the thing a line sets: by default "the title", "the
   * tagline". wording.yml passes its own, so its messages say 'the label "back"'.
   */
  nameOf?: (key: string) => string;
}

export function readYaml(sourceText: string, firstLine = 1, options: ReadYamlOptions = {}): YamlResult {
  // Text pasted from Word or a web page can carry "non-breaking" spaces, which look
  // like spaces and are not. Read them as the ordinary spaces they were meant to be.
  const source = sourceText.replace(/[\u00a0\u2007\u202f]/g, ' ');
  const nameOf = options.nameOf ?? ((key: string) => `the ${key}`);
  const lineCounter = new LineCounter();
  const doc = parseDocument(source, {
    schema: 'failsafe',
    lineCounter,
    prettyErrors: false,
    uniqueKeys: false,
    strict: true,
  });

  const problems = [...doc.errors, ...doc.warnings]
    .map((e) => ({
      code: String(e.code),
      message: e.message,
      line: lineCounter.linePos(e.pos[0]).line,
      pos: e.pos[0],
    }))
    .sort((a, b) => a.pos - b.pos);

  if (problems.length > 0) {
    const problem = diagnose(source, problems, nameOf);
    return { ok: false, problem: { line: problem.line + firstLine - 1, text: problem.text } };
  }

  const lineOf = (node: Node | null | undefined, fallback: number): number => {
    const start = node?.range?.[0];
    return start === undefined ? fallback : lineCounter.linePos(start).line + firstLine - 1;
  };

  /** From this position to the end of its line. */
  const restOfLine = (from: number): string => {
    const end = source.indexOf('\n', from);
    return source.slice(from, end === -1 ? source.length : end).replace(/\r$/, '');
  };

  /**
   * What was typed for a value without quotes, when the YAML rules would cut
   * it short or change it: text followed by " # more text", or a value that
   * starts with & or ! (which YAML reads as an instruction to itself).
   * `typedFrom` is where the value starts on its line when that is known.
   * null: the value is fine as the library read it.
   */
  const asTyped = (node: Scalar, typedFrom: number | undefined): { value: string; lostToHash?: string; trailingNote?: string } | null => {
    if (node.type !== 'PLAIN' || !node.range) return null;
    const [start, valueEnd] = node.range;
    const noted = typeof node.comment === 'string' && /^[ \t]*#/.test(restOfLine(valueEnd));
    const marked = Boolean(node.anchor) || node.tag === '!';
    if (!noted && !marked) return null;
    if (marked && typedFrom !== undefined) {
      return { value: restOfLine(typedFrom).replace(/^\s*:\s*/, '').trim() };
    }
    if (!noted) return null;
    const typed = `${source.slice(start, valueEnd)}${restOfLine(valueEnd)}`.replace(/\s*\r?\n\s*/g, ' ').trim();
    // The whole value is a note: nothing is left of it. The loader explains (see lostToHash).
    if (node.value === null || node.value === undefined || String(node.value) === '') return { value: '', lostToHash: typed };
    // "value # words": a # with a space on both sides is how a note is usually written.
    const note = /\s#\s+(\S.*)$/.exec(typed);
    return note ? { value: typed, trailingNote: note[1] } : { value: typed };
  };

  const convert = (node: unknown, fallbackLine: number, typedFrom?: number): YValue => {
    if (isMap(node)) {
      const line = lineOf(node, fallbackLine);
      const entries: YEntry[] = [];
      for (const pair of node.items) {
        const keyNode = pair.key as Node | null;
        const keyLine = lineOf(keyNode, line);
        const key = isScalar(keyNode) ? String(keyNode.value ?? '') : String(keyNode ?? '');
        entries.push({ key: key.trim(), line: keyLine, value: convert(pair.value, keyLine, keyNode?.range?.[1]) });
      }
      return { kind: 'map', line, entries };
    }
    if (isSeq(node)) {
      const line = lineOf(node, fallbackLine);
      return { kind: 'list', line, items: node.items.map((item) => convert(item, line)) };
    }
    if (isScalar(node)) {
      const typed = asTyped(node, typedFrom);
      const value = typed ? typed.value : node.value === null || node.value === undefined ? '' : String(node.value);
      // An empty value has no position of its own: use the line of its name.
      const line = value === '' ? fallbackLine : lineOf(node, fallbackLine);
      const text: YText = { kind: 'text', value: value.trim(), line };
      const curly = node.type === 'PLAIN' ? CURLY_QUOTED.exec(text.value) : null;
      if (curly) {
        text.value = curly[1].trim();
        text.curlyQuotes = true;
      }
      if (node.type === 'BLOCK_FOLDED' || node.type === 'BLOCK_LITERAL') text.block = true;
      if (typed?.lostToHash !== undefined) text.lostToHash = typed.lostToHash;
      if (typed?.trailingNote !== undefined) text.trailingNote = typed.trailingNote;
      return text;
    }
    if (isAlias(node)) return { kind: 'text', value: `*${node.source}`, line: fallbackLine };
    return { kind: 'text', value: '', line: fallbackLine };
  };

  if (doc.contents === null) return { ok: true, root: null };
  return { ok: true, root: convert(doc.contents, firstLine) };
}

/**
 * The explanation for a value that was lost because it starts with # and has
 * no quotes (see YText.lostToHash). `name` is the name before the colon.
 */
export function hashHelp(name: string, lost: string): string {
  return (
    `the value of "${name}" starts with a #, and without quotes everything from a # at the start is read as a note, so nothing is left of it. ` +
    `Put it in double quotes, like this: ${name}: "${lost.replace(/"/g, '\\"')}"`
  );
}

/** “a value”, ‘a value’ or „a value“: quotes as Word and phones type them. */
const CURLY_QUOTED = /^[\u201c\u201d\u201e\u2018\u2019]([^\u201c\u201d\u201e\u2018\u2019]*)[\u201c\u201d\u2018\u2019]$/;

/** A value that was wrapped in curly quotes, and where it is (see YText.curlyQuotes). */
export interface CurlyQuoted {
  line: number;
  /** The name before the colon; null for a line of a list. */
  name: string | null;
  /** The value as it is used, without the quotes. */
  value: string;
}

/** Every value in the file that was wrapped in curly quotes, top to bottom. */
export function curlyQuoted(root: YValue | null): CurlyQuoted[] {
  const found: CurlyQuoted[] = [];
  const walk = (value: YValue, name: string | null): void => {
    if (value.kind === 'text') {
      if (value.curlyQuotes) found.push({ line: value.line, name, value: value.value });
    } else if (value.kind === 'map') {
      for (const entry of value.entries) walk(entry.value, entry.key);
    } else {
      for (const item of value.items) walk(item, null);
    }
  };
  if (root) walk(root, null);
  return found;
}

/** What to tell Farrel about a value wrapped in curly quotes. The value is used without them. */
export function curlyQuotesHelp(found: CurlyQuoted): string {
  return (
    `${found.name === null ? 'the value on this line' : `the value of "${found.name}"`} is wrapped in curly quotes (\u201c \u201d), the kind Word and phones type. ` +
    `This kind of file only knows straight quotes ("), so I read it without them, as: ${found.value}  ` +
    `To make this message go away, replace them with straight quotes ("). On a phone, hold the quote key and pick the straight one.`
  );
}

/** A value that has " # words" after it, and where it is (see YText.trailingNote). */
export interface TrailingNote {
  line: number;
  /** The name before the colon; null for a line of a list ("- value # words"). */
  name: string | null;
  /** The whole value as it is used, # included. */
  value: string;
  /** The words after the #. */
  note: string;
}

/** Every value in the file that has " # words" after it, top to bottom. */
export function trailingNotes(root: YValue | null): TrailingNote[] {
  const found: TrailingNote[] = [];
  const walk = (value: YValue, name: string | null): void => {
    if (value.kind === 'text') {
      if (value.trailingNote !== undefined) found.push({ line: value.line, name, value: value.value, note: value.trailingNote });
    } else if (value.kind === 'map') {
      for (const entry of value.entries) walk(entry.value, entry.key);
    } else {
      for (const item of value.items) walk(item, null);
    }
  };
  if (root) walk(root, null);
  return found;
}

/**
 * What to tell Farrel about a value with " # words" after it. The words are
 * kept (a # in the middle of a text is allowed), so the message says both
 * ways out: move the note, or put the text in quotes.
 */
export function trailingNoteHelp(found: TrailingNote): string {
  return (
    `${found.name === null ? 'the value on this line' : `the value of "${found.name}"`} is read as "${found.value}", with the # and the words after it: only a line that starts with # is a note. ` +
    `If "${found.note}" was a note for yourself, move it to a line of its own that starts with #. ` +
    `If it belongs to the text, put the whole value in double quotes and this message goes away.`
  );
}

// ---------------------------------------------------------------------------
// Plain-language diagnosis
// ---------------------------------------------------------------------------

interface RawProblem {
  code: string;
  message: string;
  line: number;
}

const SPECIAL_START = /^[@`*&!%|>[\]{}]/;

function isBlankOrNote(line: string): boolean {
  const t = line.trim();
  return t === '' || t.startsWith('#');
}

function indentOf(line: string): number {
  return /^ */.exec(line)![0].length;
}

/** Shows a line inside a message, with tabs made visible. */
function show(line: string): string {
  const text = line.replace(/\t/g, '[Tab]').trim();
  return text.length > 70 ? `${text.slice(0, 67)}…` : text;
}

/** Splits "  - name: value" into its name and value. */
function splitLine(line: string): { key: string | null; value: string } {
  const text = line.trim().replace(/^-\s+/, '');
  const m = /^([^:#"'][^:]*?):(?:\s+(.*))?$/.exec(text);
  if (m) return { key: m[1].trim(), value: (m[2] ?? '').trim() };
  return { key: null, value: text };
}

function spaces(n: number): string {
  return n === 0 ? 'no spaces' : n === 1 ? '1 space' : `${n} spaces`;
}

function previousContentLine(lines: string[], index: number): number {
  for (let i = index - 1; i >= 0; i--) if (!isBlankOrNote(lines[i])) return i;
  return -1;
}

function nextContentLine(lines: string[], index: number): number {
  for (let i = index + 1; i < lines.length; i++) if (!isBlankOrNote(lines[i])) return i;
  return -1;
}

/** Where the words of a line start: after its spaces and, in a list, after the dash. */
function wordsStartAt(line: string): number {
  const dash = /^ *-\s+/.exec(line);
  return dash ? dash[0].length : indentOf(line);
}

/** "links:" or "menu:": a name with nothing after its colon, which starts a group. */
const GROUP_START = /^( *)(?:-\s+)?([A-Za-z][^:#]*?):\s*$/;

/**
 * "Email:you@example.org": a name, a colon and a value with no space between
 * them. The name may be two or three words ("Google Scholar:TODO"). A web
 * address ("https://...") is not one of these.
 */
function gluedColon(line: string): { lead: string; name: string; value: string } | null {
  const m = /^( *(?:-\s+)?)([A-Za-z][\w-]*(?: [\w&-]+){0,3}):([^\s/].*)$/.exec(line);
  if (!m || /^(https?|mailto|doi)$/i.test(m[2])) return null;
  return { lead: m[1], name: m[2], value: m[3].trim() };
}

function gluedColonProblem(lines: string[], i: number): YamlProblem | null {
  const glued = gluedColon(lines[i]);
  if (!glued) return null;
  return {
    line: i + 1,
    text:
      `on the line "${show(lines[i])}" there is no space after the colon, so I can't tell the name from the value. ` +
      `Write it like this: ${glued.name}: ${glued.value}`,
  };
}

/**
 * The first line of a group is the one out of step: the lines under it line
 * up with each other, and it starts further left or right than they do.
 * `first` is that line; null when it is not the first line of a group, or
 * when the lines under it do not agree with each other either.
 */
function firstLineOutOfStep(lines: string[], first: number): YamlProblem | null {
  const header = previousContentLine(lines, first);
  if (header < 0) return null;
  const group = GROUP_START.exec(lines[header]);
  if (!group) return null;
  const base = group[1].length;
  const there = indentOf(lines[first]);
  if (there < base) return null;
  // The other lines of the group: everything below that starts further right than the group's name.
  const rest: number[] = [];
  for (let i = nextContentLine(lines, first); i >= 0 && indentOf(lines[i]) > base; i = nextContentLine(lines, i)) rest.push(i);
  if (rest.length === 0) return null;
  const isDash = (i: number): boolean => /^ *-(\s|$)/.test(lines[i]);
  const list = isDash(first);
  // In a list, only the lines that start with a dash have to line up with the first one.
  const siblings = list ? rest.filter(isDash) : rest;
  if (siblings.length === 0) return null;
  const wanted = indentOf(lines[siblings[0]]);
  if (wanted === there || siblings.some((i) => indentOf(lines[i]) !== wanted)) return null;
  if (list && rest.some((i) => !isDash(i) && indentOf(lines[i]) <= wanted)) return null;
  // With a single line to compare with, either of the two could be the odd one:
  // only blame the first when the other one follows the usual two spaces.
  if (siblings.length === 1 && wanted !== base + 2) return null;
  const others = list
    ? `the other lines of the list under "${group[2]}" that start with a dash`
    : siblings.length === 1
      ? `the line under it ("${show(lines[siblings[0]])}")`
      : `the other lines under "${group[2]}" (lines ${siblings[0] + 1} to ${siblings[siblings.length - 1] + 1})`;
  return {
    line: first + 1,
    text:
      `the line "${show(lines[first])}" starts with ${spaces(there)}, but ${others} ${siblings.length === 1 && !list ? 'starts' : 'start'} with ${spaces(wanted)}. ` +
      `Make this line start with exactly ${spaces(wanted)} too (space bar, not Tab), so that they line up. The other lines are fine as they are.`,
  };
}

/**
 * A line in the middle of a group that is the only one out of step: every
 * other line of its kind under the same group name starts with the same
 * number of spaces. null when the group cannot be found or its lines do not
 * agree with each other.
 */
function outOfStepInGroup(lines: string[], index: number): YamlProblem | null {
  const here = indentOf(lines[index]);
  let header = previousContentLine(lines, index);
  while (header >= 0 && !(GROUP_START.test(lines[header]) && indentOf(lines[header]) < here)) header = previousContentLine(lines, header);
  if (header < 0) return null;
  const group = GROUP_START.exec(lines[header])!;
  const base = group[1].length;
  const isDash = (i: number): boolean => /^ *-(\s|$)/.test(lines[i]);
  const siblings: number[] = [];
  for (let i = nextContentLine(lines, header); i >= 0 && indentOf(lines[i]) > base; i = nextContentLine(lines, i)) {
    if (i !== index && isDash(i) === isDash(index)) siblings.push(i);
  }
  if (siblings.length < 2) return null;
  const wanted = indentOf(lines[siblings[0]]);
  if (wanted === here || siblings.some((i) => indentOf(lines[i]) !== wanted)) return null;
  return {
    line: index + 1,
    text:
      `the line "${show(lines[index])}" starts with ${spaces(here)}, but the other lines like it under "${group[2]}" start with ${spaces(wanted)}. ` +
      `Make this line start with exactly ${spaces(wanted)} too (space bar, not Tab), so that they line up.`,
  };
}

function indentationProblem(lines: string[], index: number): YamlProblem | null {
  const above = previousContentLine(lines, index);
  if (above < 0) return null;
  const here = indentOf(lines[index]);
  const there = indentOf(lines[above]);
  if (here === there) return null;
  // The line above is the first of its group and the only one out of step.
  const firstOfGroup = firstLineOutOfStep(lines, above);
  if (firstOfGroup) return firstOfGroup;
  // The line above is the odd one out: the lines on both sides of it line up
  // with each other and it starts further left (it lost its spaces). Point at
  // that line, not at the innocent one after it.
  const before = previousContentLine(lines, above);
  if (before >= 0 && there < here && wordsStartAt(lines[before]) === here && splitLine(lines[above]).value !== '') {
    return {
      line: above + 1,
      text:
        `the line "${show(lines[above])}" starts with ${spaces(there)}, but the lines above and below it start with ${spaces(here)}, so it has dropped out of its group. ` +
        `Put ${spaces(here)} at the start of that line (with the space bar, not Tab) so it lines up with them.`,
    };
  }
  // The line above is complete on its own ("menu-side: left"), so nothing can sit
  // under it: this line has spaces it should not have.
  const aboveValue = splitLine(lines[above]).value;
  const target = wordsStartAt(lines[above]);
  if (here > target && splitLine(lines[above]).key !== null && aboveValue !== '' && !/^[>|][+-]?$/.test(aboveValue)) {
    return {
      line: index + 1,
      text:
        `the line "${show(lines[index])}" starts with ${spaces(here)}, but it has to line up with the line above it ("${show(lines[above])}"), which starts with ${spaces(target)}. ` +
        `${target === 0 ? 'Delete the spaces at the start of the line.' : `Make it start with exactly ${spaces(target)} (space bar, not Tab).`}`,
    };
  }
  const amongSiblings = outOfStepInGroup(lines, index);
  if (amongSiblings) return amongSiblings;
  return {
    line: index + 1,
    text:
      `the line "${show(lines[index])}" starts with ${spaces(here)}, but the line above it starts with ${spaces(there)}, so I can't tell which group it belongs to. ` +
      `Add or remove spaces at the start (with the space bar, not Tab) until it lines up exactly with the lines that belong with it.`,
  };
}

/** "name:" with nothing after it, or "name: >": the start of a text that runs over the lines below. */
const TEXT_START = /^( *)([A-Za-z][\w-]*):\s*([>|][+-]?)?\s*$/;

/** True for a line of ordinary writing, as opposed to "name: value" or "- item". */
function looksLikeProse(line: string): boolean {
  const t = line.trim();
  if (t === '' || t.startsWith('#') || /^-\s/.test(t)) return false;
  return !/^[^\s:]+(\s[^\s:]+){0,2}:(\s|$)/.test(t);
}

/**
 * Slips that can be recognised from the lines themselves, whatever the YAML
 * library made of them: a text under "bio: >" that lost its spaces, a first
 * line that starts with spaces, a list line without its dash, a colon with no
 * space after it. `near` is the line (index) the library complained about.
 */
function knownSlip(lines: string[], near: number): YamlProblem | null {
  // The very first line of the block starts with spaces.
  const firstContent = nextContentLine(lines, -1);
  if (firstContent >= 0 && indentOf(lines[firstContent]) > 0 && lines.some((l) => !isBlankOrNote(l) && indentOf(l) === 0)) {
    return {
      line: firstContent + 1,
      text:
        `the line "${show(lines[firstContent])}" starts with ${spaces(indentOf(lines[firstContent]))}, but it is the first line of its group, so it has to start at the very edge. ` +
        `Delete the spaces at the start of that line.`,
    };
  }

  for (let i = 0; i < lines.length; i++) {
    const start = TEXT_START.exec(lines[i]);
    if (!start) continue;
    const below = nextContentLine(lines, i);
    if (below < 0) continue;
    const base = start[1].length;
    // "bio: >" and then text that does not start with spaces.
    if (start[3] !== undefined && indentOf(lines[below]) <= base && looksLikeProse(lines[below])) {
      return {
        line: below + 1,
        text:
          `the line "${show(lines[below])}" belongs to the text of "${start[2]}" above it, and every line of that text has to start with ${spaces(base + 2)}. ` +
          `Put ${spaces(base + 2)} at the start of this line, and of every other line of that text (space bar, not Tab).`,
      };
    }
    // "links:" and then "  Email:you@example.org": the first line of a group
    // lost the space after its colon. Not a text that needs a >: the lines
    // under it, if any, are written as a name, a colon and a value.
    if (start[3] === undefined && indentOf(lines[below]) > base && Math.abs(below - near) <= 12 && gluedColon(lines[below])) {
      const after = nextContentLine(lines, below);
      if (after < 0 || indentOf(lines[after]) <= base || !looksLikeProse(lines[after])) return gluedColonProblem(lines, below);
    }
    // "bio:" without the > and then indented text.
    if (start[3] === undefined && indentOf(lines[below]) > base && looksLikeProse(lines[below]) && Math.abs(below - near) <= 12) {
      let end = below;
      while (nextContentLine(lines, end) >= 0 && indentOf(lines[nextContentLine(lines, end)]) > base) end = nextContentLine(lines, end);
      if (end > below || /:(\s|$)/.test(lines[below])) {
        return {
          line: i + 1,
          text:
            `the text of "${start[2]}" runs over the lines below it, and for that the first line needs a > after the colon. ` +
            `Write this line as  ${start[2]}: >  and keep the lines of text under it indented as they are.`,
        };
      }
    }
  }

  for (const i of [near, previousContentLine(lines, near)]) {
    if (i < 0 || i >= lines.length || isBlankOrNote(lines[i])) continue;
    // "-section: home": no space after the dash.
    const dashGlued = /^( *)-([^\s-].*)$/.exec(lines[i]);
    if (dashGlued) {
      return {
        line: i + 1,
        text:
          `on the line "${show(lines[i])}" there is no space after the dash. ` +
          `Write it like this, with ${spaces(dashGlued[1].length)} in front:  - ${dashGlued[2].trim()}`,
      };
    }
    // A line of a list that has no dash.
    if (!/^ *-(\s|$)/.test(lines[i])) {
      let sibling = previousContentLine(lines, i);
      while (sibling >= 0 && indentOf(lines[sibling]) > indentOf(lines[i])) sibling = previousContentLine(lines, sibling);
      if (sibling >= 0 && indentOf(lines[sibling]) === indentOf(lines[i]) && /^ *-\s/.test(lines[sibling])) {
        return {
          line: i + 1,
          text:
            `the line "${show(lines[i])}" is part of a list, and every entry of a list starts with a dash and a space. ` +
            `Write it like this, with ${spaces(indentOf(lines[i]))} in front:  - ${lines[i].trim()}`,
        };
      }
    }
    // "title:A project": no space after the colon.
    const glued = gluedColonProblem(lines, i);
    if (glued) return glued;
  }
  return null;
}

function unclosedQuoteLine(lines: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    if (isBlankOrNote(lines[i])) continue;
    const { value } = splitLine(lines[i]);
    const quote = value[0];
    if (quote !== '"' && quote !== "'") continue;
    const rest = value.slice(1).replace(quote === '"' ? /\\./g : /''/g, '');
    if (!rest.includes(quote)) return i;
  }
  return -1;
}

function diagnose(source: string, problems: RawProblem[], nameOf: (key: string) => string): YamlProblem {
  const lines = source.split(/\r?\n/);

  // 1. A Tab at the start of a line. Always the first thing to fix.
  for (let i = 0; i < lines.length; i++) {
    if (/^ *\t/.test(lines[i]) && lines[i].trim() !== '') {
      return {
        line: i + 1,
        text:
          `the line "${show(lines[i])}" starts with a Tab, and this kind of file only understands spaces. ` +
          `Delete the gap at the start of the line and type spaces with the space bar instead, so it lines up with the lines around it.`,
      };
    }
  }

  // 2. A quote that opens and never closes.
  if (problems.some((p) => /closing.*quote/i.test(p.message))) {
    const i = unclosedQuoteLine(lines);
    if (i >= 0) {
      const quote = splitLine(lines[i]).value[0];
      return {
        line: i + 1,
        text:
          `the line "${show(lines[i])}" opens a quote (${quote}) that is never closed, so everything after it is swallowed. ` +
          `Add a matching ${quote} at the end of the value on that line.`,
      };
    }
  }

  const first = problems[0];
  let index = Math.min(Math.max(first.line, 1), lines.length) - 1;
  if (isBlankOrNote(lines[index])) {
    const back = previousContentLine(lines, index);
    if (back >= 0) index = back;
  }
  const line = lines[index] ?? '';
  const { key, value } = splitLine(line);

  // 3. A colon followed by a space inside a value that has no quotes.
  if (/Nested mappings/i.test(first.message)) {
    const curly = key !== null ? CURLY_QUOTED.exec(value) : null;
    if (key !== null && curly) {
      return {
        line: index + 1,
        text:
          `${nameOf(key)} is wrapped in curly quotes (\u201c \u201d), the kind Word and phones type, and this kind of file only knows straight quotes ("). With a colon inside the text, it needs them. ` +
          `Replace them with straight ones (on a phone, hold the quote key and pick the straight one), like this: ${key}: "${curly[1].trim().replace(/"/g, '\\"')}"`,
      };
    }
    // "show: yes  - section: igem": the next line of a list ended up at the end of this one.
    const joined = key !== null ? /^(.*?\S)\s+(-\s+[A-Za-z][\w-]*:(?:\s.*)?)$/.exec(value) : null;
    if (key !== null && joined) {
      let sibling = previousContentLine(lines, index + 1);
      while (sibling >= 0 && !/^ *-\s/.test(lines[sibling])) sibling = previousContentLine(lines, sibling);
      const lead = sibling >= 0 ? indentOf(lines[sibling]) : Math.max(0, indentOf(line) - 2);
      return {
        line: index + 1,
        text:
          `two lines have run together on the line "${show(line)}": a line break is missing before "${show(joined[2])}". ` +
          `Click just before that dash and press Enter, so the line ends after "${key}: ${show(joined[1])}". The new line has to start with ${spaces(lead)}, then the dash.`,
      };
    }
    if (key !== null && /:(\s|$)/.test(value)) {
      const quoted = `"${value.replace(/"/g, '\\"')}"`;
      return {
        line: index + 1,
        text:
          `${nameOf(key)} contains a colon followed by a space ("${show(value)}"), and this kind of file reads that as the start of a new setting. ` +
          `Put the whole text in double quotes, like this: ${key}: ${quoted}`,
      };
    }
    const known = knownSlip(lines, index);
    if (known) return known;
    // Otherwise the next line was read as a continuation of this one, which
    // happens when it starts with more spaces than it should.
    const next = nextContentLine(lines, index);
    if (next >= 0 && indentOf(lines[next]) > indentOf(line)) {
      const found = indentationProblem(lines, next);
      if (found) return found;
    }
  }

  // 4. Slips that show in the lines themselves (see knownSlip).
  const slip = knownSlip(lines, index);
  if (slip) return slip;

  // 4b. A list entry ("- section: igem") straight after "name: value" lines
  // that are not a list: a block pasted into the wrong group. The library
  // points at the last good line; the line to look at is the one with the dash.
  for (const at of [index, nextContentLine(lines, index)]) {
    if (at < 0 || !/^ *-\s/.test(lines[at])) continue;
    const above = previousContentLine(lines, at);
    if (above < 0 || /^ *-(\s|$)/.test(lines[above])) continue;
    const aboveLine = splitLine(lines[above]);
    if (aboveLine.key === null || aboveLine.value === '' || indentOf(lines[above]) !== indentOf(lines[at])) continue;
    let end = at;
    while (nextContentLine(lines, end) >= 0 && indentOf(lines[nextContentLine(lines, end)]) > indentOf(lines[at]) && !/^ *-\s/.test(lines[nextContentLine(lines, end)])) {
      end = nextContentLine(lines, end);
    }
    let owner = previousContentLine(lines, above + 1);
    while (owner >= 0 && indentOf(lines[owner]) >= indentOf(lines[at])) owner = previousContentLine(lines, owner);
    const group = owner >= 0 ? splitLine(lines[owner]).key : null;
    return {
      line: at + 1,
      text:
        `the line "${show(lines[at])}" starts with a dash, but it sits ${group ? `under "${group}"` : 'in a group'} whose lines are written as a name, a colon and a value ("${show(lines[above])}"), not as a list. It looks as if a block was pasted in the wrong place. ` +
        `Cut ${end > at ? `lines ${at + 1} to ${end + 1}` : `line ${at + 1}`} and paste ${end > at ? 'them' : 'it'} where the other lines that start with a dash are${/section\s*:/.test(lines[at]) ? ' (under "menu:")' : ''}, lined up with them.`,
    };
  }

  // 5. Spaces at the start of the line that do not match the neighbours.
  if (
    /same column/i.test(first.message) ||
    /Sequence item without/i.test(first.message) ||
    /block sequence may not/i.test(first.message) ||
    /Implicit (map )?keys need/i.test(first.message)
  ) {
    const found = indentationProblem(lines, index);
    if (found) return found;
    // The library points at the line before the one that is out of place when
    // there are notes or empty lines between the two.
    const next = nextContentLine(lines, index);
    const after = next >= 0 ? indentationProblem(lines, next) : null;
    if (after) return after;
  }

  // 6. A [ or { that is never closed.
  if (/^[[{]/.test(value) && !value.includes(value[0] === '[' ? ']' : '}')) {
    const open = value[0];
    const close = open === '[' ? ']' : '}';
    return {
      line: index + 1,
      text:
        `the line "${show(line)}" opens a ${open} that is never closed. ` +
        `Add ${close} at the end of the line, or put the whole value in double quotes if the ${open} is part of the text.`,
    };
  }

  // 7. Text after a closing quote.
  if ((value.startsWith('"') || value.startsWith("'")) && key !== null) {
    return {
      line: index + 1,
      text:
        `on the line "${show(line)}" the quotes don't wrap the whole value: there is text outside them. ` +
        `Put one quote at the very start of the value and one at the very end, and nothing after it.`,
    };
  }

  // 8. A value that starts with a character that means something special.
  if (SPECIAL_START.test(value)) {
    return {
      line: index + 1,
      text:
        `on the line "${show(line)}" the value starts with ${value[0]} , which has a special meaning in this kind of file. ` +
        `Put the whole value in double quotes, like this: ${key ?? 'name'}: "${value.replace(/"/g, '\\"')}"`,
    };
  }

  const indentation = indentationProblem(lines, index);
  if (indentation && /indent|column/i.test(first.message)) return indentation;

  return {
    line: index + 1,
    text:
      `I can't make sense of the line "${show(line)}". ` +
      `Each line should be a name, a colon, a space and then the value, lined up with the lines around it; if the value contains punctuation such as : or #, put it in double quotes.`,
  };
}
