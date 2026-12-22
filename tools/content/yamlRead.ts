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

export function readYaml(source: string, firstLine = 1, options: ReadYamlOptions = {}): YamlResult {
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

function indentationProblem(lines: string[], index: number): YamlProblem | null {
  const above = previousContentLine(lines, index);
  if (above < 0) return null;
  const here = indentOf(lines[index]);
  const there = indentOf(lines[above]);
  if (here === there) return null;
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
  return {
    line: index + 1,
    text:
      `the line "${show(lines[index])}" starts with ${spaces(here)}, but the line above it starts with ${spaces(there)}, so I can't tell which group it belongs to. ` +
      `Add or remove spaces at the start (with the space bar, not Tab) until it lines up exactly with the lines that belong with it.`,
  };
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
    if (key !== null && /:(\s|$)/.test(value)) {
      const quoted = `"${value.replace(/"/g, '\\"')}"`;
      return {
        line: index + 1,
        text:
          `${nameOf(key)} contains a colon followed by a space ("${show(value)}"), and this kind of file reads that as the start of a new setting. ` +
          `Put the whole text in double quotes, like this: ${key}: ${quoted}`,
      };
    }
    // Otherwise the next line was read as a continuation of this one, which
    // happens when it starts with more spaces than it should.
    const next = nextContentLine(lines, index);
    if (next >= 0 && indentOf(lines[next]) > indentOf(line)) {
      const found = indentationProblem(lines, next);
      if (found) return found;
    }
  }

  // 4. Spaces at the start of the line that do not match the neighbours.
  if (
    /same column/i.test(first.message) ||
    /Sequence item without/i.test(first.message) ||
    /block sequence may not/i.test(first.message) ||
    /Implicit (map )?keys need/i.test(first.message)
  ) {
    const found = indentationProblem(lines, index);
    if (found) return found;
  }

  // 5. A [ or { that is never closed.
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

  // 6. Text after a closing quote.
  if ((value.startsWith('"') || value.startsWith("'")) && key !== null) {
    return {
      line: index + 1,
      text:
        `on the line "${show(line)}" the quotes don't wrap the whole value: there is text outside them. ` +
        `Put one quote at the very start of the value and one at the very end, and nothing after it.`,
    };
  }

  // 7. A value that starts with a character that means something special.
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
