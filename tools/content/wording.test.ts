// my-site/wording.yml and the built-in labels in defaults.ts must list
// exactly the same labels, so that every label can be changed by Farrel and
// every label has a fallback.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_WORDING } from './defaults.ts';
import type { Message } from './messages.ts';
import { camelToKebab, kebabToCamel } from './text.ts';
import { wordingYaml } from './testSite.ts';
import { readWording } from './wording.ts';
import { readYaml } from './yamlRead.ts';

const REAL = resolve(__dirname, '../../my-site/wording.yml');

function keysOf(groups: Record<string, Record<string, unknown>>): string[] {
  return Object.entries(groups)
    .flatMap(([group, labels]) => Object.keys(labels).map((key) => `${group}.${key}`))
    .sort();
}

describe('wording', () => {
  it('my-site/wording.yml has exactly the same labels as the defaults', () => {
    const parsed = readYaml(readFileSync(REAL, 'utf8'));
    if (!parsed.ok) throw new Error(`wording.yml, line ${parsed.problem.line}: ${parsed.problem.text}`);
    if (parsed.root?.kind !== 'map') throw new Error('wording.yml has no groups');
    const inFile: Record<string, Record<string, unknown>> = {};
    for (const group of parsed.root.entries) {
      if (group.value.kind !== 'map') throw new Error(`the group ${group.key} has no labels`);
      inFile[kebabToCamel(group.key)] = Object.fromEntries(
        group.value.entries.map((e) => [kebabToCamel(e.key), true]),
      );
    }
    expect(keysOf(inFile)).toEqual(keysOf(DEFAULT_WORDING));
  });

  it('my-site/wording.yml loads without a single message', () => {
    const messages: Message[] = [];
    readWording(readFileSync(REAL, 'utf8'), messages);
    expect(messages).toEqual([]);
  });

  it('label names survive the trip between like-this and likeThis', () => {
    for (const [group, labels] of Object.entries(DEFAULT_WORDING)) {
      expect(kebabToCamel(camelToKebab(group))).toBe(group);
      for (const key of Object.keys(labels)) expect(kebabToCamel(camelToKebab(key))).toBe(key);
    }
  });

  it('every built-in label is a non-empty line of text', () => {
    for (const labels of Object.values(DEFAULT_WORDING)) {
      for (const value of Object.values(labels)) {
        expect(typeof value).toBe('string');
        expect((value as string).trim()).not.toBe('');
        expect(value as string).not.toContain('\n');
      }
    }
  });

  it('uses a changed label', () => {
    const messages: Message[] = [];
    const wording = readWording(
      wordingYaml().replace('hide-sidebars: "Hide sidebars"', 'hide-sidebars: Focus on the protein'),
      messages,
    );
    expect(messages).toEqual([]);
    expect(wording.toolbar.hideSidebars).toBe('Focus on the protein');
    expect(wording.toolbar.showSidebars).toBe(DEFAULT_WORDING.toolbar.showSidebars);
  });

  it('falls back and suggests when a label is misspelt', () => {
    const messages: Message[] = [];
    const source = wordingYaml().replace('  download-cv:', '  downlod-cv:');
    const wording = readWording(source, messages);
    const line = source.split('\n').findIndex((l) => l.includes('downlod-cv')) + 1;
    expect(wording.content.downloadCv).toBe(DEFAULT_WORDING.content.downloadCv);
    const unknown = messages.find((m) => m.text.includes('downlod-cv'))!;
    expect(unknown.level).toBe('warning');
    expect(unknown.file).toBe('wording.yml');
    expect(unknown.line).toBe(line);
    expect(unknown.text).toContain('the group "content" has no label called "downlod-cv"');
    expect(unknown.text).toContain('Did you mean "download-cv"?');
    const missing = messages.find((m) => m.text.includes('is missing the label'))!;
    expect(missing.text).toContain('download-cv');
    expect(missing.text).toContain('built-in wording');
  });

  it('falls back and suggests when a group is misspelt or missing', () => {
    const messages: Message[] = [];
    const wording = readWording(wordingYaml().replace('\nviewer:', '\nviewr:'), messages);
    expect(wording.viewer).toEqual(DEFAULT_WORDING.viewer);
    expect(messages.map((m) => m.level)).toEqual(['warning', 'warning']);
    expect(messages[0].text).toContain('I don\'t know a group of labels called "viewr"');
    expect(messages[0].text).toContain('Did you mean "viewer"?');
    expect(messages[1].text).toContain('the group viewer is missing');
  });

  it('warns when a {placeholder} is lost or unknown', () => {
    const messages: Message[] = [];
    readWording(
      wordingYaml()
        .replace('fold-protein: "Fold {protein}"', 'fold-protein: Fold it')
        .replace('open-cv: "Open CV"', 'open-cv: Open {name}'),
      messages,
    );
    expect(messages).toHaveLength(2);
    expect(messages[0].text).toContain('"palette: fold-protein" no longer contains {protein}');
    expect(messages[1].text).toContain('"palette: open-cv" contains {name}');
  });

  it('uses the built-in labels when the file is missing', () => {
    const messages: Message[] = [];
    const wording = readWording(null, messages);
    expect(wording).toEqual(DEFAULT_WORDING);
    expect(messages).toHaveLength(1);
    expect(messages[0].level).toBe('warning');
  });

  it('explains a label that needs quotes', () => {
    const messages: Message[] = [];
    readWording(wordingYaml().replace('search: "Search"', 'search: Search: everything'), messages);
    expect(messages[0].level).toBe('error');
    expect(messages[0].text).toContain('contains a colon followed by a space');
    expect(messages[0].text).toContain('search: "Search: everything"');
  });
});
