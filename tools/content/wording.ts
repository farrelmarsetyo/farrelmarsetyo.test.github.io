// Reads my-site/wording.yml: every button label and message on the site.
//
// The file has groups (toolbar, content, viewer, ...) and, indented under
// each, one line per label. Names are written like-this in the file and
// likeThis in the code. Anything missing or misspelt falls back to the
// built-in label in defaults.ts with a warning.

import { DEFAULT_WORDING } from './defaults.ts';
import type { Wording } from './defaults.ts';
import type { Message } from './messages.ts';
import { MessageList } from './messages.ts';
import { camelToKebab, didYouMean, hasTodo, kebabToCamel } from './text.ts';
import { curlyQuoted, curlyQuotesHelp, hashHelp, readYaml, trailingNoteHelp, trailingNotes } from './yamlRead.ts';

export const WORDING_FILE = 'wording.yml';

type LooseWording = Record<string, Record<string, string>>;

function copyDefaults(): Wording {
  const out: LooseWording = {};
  for (const [group, labels] of Object.entries(DEFAULT_WORDING)) out[group] = { ...labels };
  return out as unknown as Wording;
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
}

export function readWording(source: string | null, messages: Message[]): Wording {
  const msgs = new MessageList(messages, WORDING_FILE);
  const wording = copyDefaults();
  const loose = wording as unknown as LooseWording;
  const defaults = DEFAULT_WORDING as unknown as LooseWording;

  if (source === null) {
    msgs.warning(
      'this file is missing, so the site uses its built-in labels. Bring it back from the History of the my-site folder on github.com if you want to change any wording.',
    );
    return wording;
  }

  const parsed = readYaml(source, 1, { nameOf: (key) => `the label "${key}"` });
  if (!parsed.ok) {
    msgs.error(parsed.problem.text, parsed.problem.line);
    return wording;
  }
  if (parsed.root === null || parsed.root.kind !== 'map') {
    msgs.warning(
      'this file has no labels in it, so the site uses its built-in labels. Bring it back from its History on github.com if it was emptied by accident.',
    );
    return wording;
  }

  // "back: Back # the arrow button": the note would be shown as part of the label.
  for (const found of trailingNotes(parsed.root)) msgs.warning(trailingNoteHelp(found), found.line);
  for (const found of curlyQuoted(parsed.root)) msgs.warning(curlyQuotesHelp(found), found.line);

  const sourceLines = source.split(/\r?\n/);
  const groupNames = Object.keys(defaults).map(camelToKebab);
  const seenGroups = new Set<string>();

  for (const groupEntry of parsed.root.entries) {
    const group = kebabToCamel(groupEntry.key);
    if (!(group in defaults)) {
      msgs.warning(
        `I don't know a group of labels called "${groupEntry.key}", so I'm ignoring it.${didYouMean(groupEntry.key, groupNames)}`,
        groupEntry.line,
      );
      continue;
    }
    seenGroups.add(group);
    if (groupEntry.value.kind !== 'map') {
      msgs.warning(
        `the group "${groupEntry.key}" should be followed by indented lines, one per label (two spaces at the start). I'm using the built-in labels for this group.`,
        groupEntry.line,
      );
      continue;
    }
    const labelNames = Object.keys(defaults[group]).map(camelToKebab);
    const seenLabels = new Set<string>();
    for (const entry of groupEntry.value.entries) {
      const key = kebabToCamel(entry.key);
      const where = `${groupEntry.key}: ${entry.key}`;
      if (!(key in defaults[group])) {
        msgs.warning(
          `the group "${groupEntry.key}" has no label called "${entry.key}", so I'm ignoring it.${didYouMean(entry.key, labelNames)}`,
          entry.line,
        );
        continue;
      }
      seenLabels.add(key);
      const fallback = defaults[group][key];
      if (entry.value.kind !== 'text') {
        // "back: [Back]" or "hint: {keys} to move": the bracket starts a list or a group in this kind of file.
        const typed = (sourceLines[entry.line - 1] ?? '').replace(/^[^:]*:\s*/, '').trim();
        const bracket = /^[[{]/.exec(typed)?.[0];
        msgs.warning(
          bracket
            ? `the label "${where}" starts with ${bracket} and has no quotes around it, and this kind of file reads a ${bracket} at the start as something other than text. Put the whole label in double quotes, like this: ${entry.key}: "${typed.replace(/"/g, '\\"')}"  I'm using the built-in wording "${fallback}" for now.`
            : `the label "${where}" should be one line of text, but I found ${entry.value.kind === 'list' ? 'a list' : 'a group of lines'} under it. Put the whole label on one line after the colon. I'm using the built-in wording "${fallback}" for now.`,
          entry.line,
        );
        continue;
      }
      const value = entry.value.value;
      if (value === '' && entry.value.lostToHash !== undefined) {
        msgs.warning(
          `${hashHelp(entry.key, entry.value.lostToHash)}  I'm using the built-in wording "${fallback}" for now.`,
          entry.line,
        );
        continue;
      }
      if (value === '') {
        msgs.warning(
          `the label "${where}" is empty, so I'm using the built-in wording "${fallback}". Write the words you want after the colon.`,
          entry.line,
        );
        continue;
      }
      if (hasTodo(value)) {
        msgs.todo(where, `the label "${where}" still says TODO, so the site uses the built-in wording "${fallback}".`, entry.line);
        continue;
      }
      const lost = placeholders(fallback).filter((p) => !placeholders(value).includes(p));
      if (lost.length > 0) {
        msgs.warning(
          `the label "${where}" no longer contains {${lost[0]}}, which the site replaces with the real ${lost[0]}. Put {${lost[0]}} back where it should appear, curly brackets included.`,
          entry.line,
        );
      }
      const unknown = placeholders(value).filter((p) => !placeholders(fallback).includes(p));
      if (unknown.length > 0) {
        msgs.warning(
          `the label "${where}" contains {${unknown[0]}}, which the site doesn't know how to fill in, so visitors would see it as typed.${placeholders(fallback).length > 0 ? ` This label can use ${placeholders(fallback).map((p) => `{${p}}`).join(', ')}.` : ' This label has nothing to fill in; remove the curly brackets.'}`,
          entry.line,
        );
      }
      loose[group][key] = value;
    }
    const missingLabels = Object.keys(defaults[group])
      .filter((key) => !seenLabels.has(key))
      .map(camelToKebab);
    if (missingLabels.length > 0) {
      const example = missingLabels[0];
      msgs.warning(
        `the group "${groupEntry.key}" is missing ${missingLabels.length === 1 ? 'the label' : 'these labels'}: ${missingLabels.join(', ')}. I'm using the built-in wording for ${missingLabels.length === 1 ? 'it' : 'them'}; to choose your own, add a line under ${groupEntry.key} with two spaces in front, like this: ${example}: ${defaults[group][kebabToCamel(example)]}`,
        groupEntry.line,
      );
    }
  }

  const missingGroups = Object.keys(defaults)
    .filter((group) => !seenGroups.has(group))
    .map(camelToKebab);
  if (missingGroups.length > 0) {
    msgs.warning(
      `${missingGroups.length === 1 ? 'the group' : 'these groups are missing:'} ${missingGroups.join(', ')}${missingGroups.length === 1 ? ' is missing' : ''}. I'm using the built-in labels for ${missingGroups.length === 1 ? 'it' : 'them'}; to change those labels, copy the ${missingGroups.length === 1 ? 'group' : 'groups'} back from the History of this file on github.com.`,
    );
  }

  return wording;
}
