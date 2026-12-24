// Builds small throw-away content folders for the tests.

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_WORDING } from './defaults.ts';
import { loadSite } from './loadSite.ts';
import type { LoadOptions, LoadResult } from './loadSite.ts';
import type { Message } from './messages.ts';
import { camelToKebab } from './text.ts';

/** A correct settings.yml. Line numbers matter: tests point at them. */
export const SETTINGS = `name: Test Person
tagline: A tagline
bio: A short bio.
affiliation: Some University
photo: TODO
site-address: https://example.github.io
links:
  Email: person@example.com
  GitHub: https://github.com/example
menu:
  - section: home
    name: Home
    show: yes
  - section: research
    name: Research
    show: yes
  - section: publications
    name: Publications
    show: yes
  - section: igem
    name: iGEM
    show: yes
  - section: talks-and-awards
    name: Talks & awards
    show: yes
  - section: blog
    name: Blog
    show: yes
  - section: about
    name: About
    show: yes
  - section: contact
    name: Contact
    show: yes
featured: []
featured-count: 2
menu-side: left
menu-width: 300
content-width: 330
font: commit-mono
text-size: 15
theme: system
colours-light:
  background: "#ffffff"
  text: "#16181d"
  muted: "#6a6f7a"
  line: "#e3e5e8"
  accent: "#0b6e69"
colours-dark:
  background: "#0f1413"
  text: "#e8eaed"
  muted: "#9198a1"
  line: "#2a2e33"
  accent: "#4fd1c5"
protein: villin
heat: 15
challenge: yes
`;

/** The line (counting from 1) of SETTINGS that starts with this text. */
export function settingsLine(start: string, source = SETTINGS): number {
  const index = source.split('\n').findIndex((l) => l.trimStart().startsWith(start));
  if (index < 0) throw new Error(`no line starts with "${start}"`);
  return index + 1;
}

/** wording.yml written out from the built-in labels. */
export function wordingYaml(): string {
  const lines: string[] = [];
  for (const [group, labels] of Object.entries(DEFAULT_WORDING)) {
    lines.push(`${camelToKebab(group)}:`);
    for (const [key, value] of Object.entries(labels)) {
      lines.push(`  ${camelToKebab(key)}: ${JSON.stringify(value)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export const PROJECT = `---
title: A project
type: project
date: 2025-10-25
summary: One sentence.
---

The text of the project.
`;

const BASE: Record<string, string> = {
  'settings.yml': SETTINGS,
  'pages/about.md': '---\ntitle: About\n---\n\n## Bio\n\nSome words.\n\n## Education\n\nMore words.\n',
  'pages/contact.md': '---\ntitle: Contact\n---\n\nWrite to me.\n',
  'pages/about-this-simulation.md': '---\ntitle: About this simulation\n---\n\nOne bead per residue.\n',
  'projects/a-project.md': PROJECT,
  'files/cv.pdf': '%PDF-1.4 test',
};

export interface TestSite extends LoadResult {
  dir: string;
  /** Messages of one level, optionally for one file. */
  of: (level: Message['level'], file?: string) => Message[];
}

/**
 * Writes a correct little site, with `files` added or replacing the basics
 * (null removes a file), then loads it.
 */
export async function loadTestSite(
  files: Record<string, string | Buffer | null> = {},
  more: Pick<LoadOptions, 'publishedAddress'> = {},
): Promise<TestSite> {
  const dir = mkdtempSync(join(tmpdir(), 'site-content-'));
  const all: Record<string, string | Buffer | null> = {
    'wording.yml': wordingYaml(),
    ...BASE,
    ...files,
  };
  for (const [name, content] of Object.entries(all)) {
    if (content === null) continue;
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  const result = await loadSite(dir, { cacheDir: join(dir, '.image-cache'), ...more });
  return {
    ...result,
    dir,
    of: (level, file) =>
      result.messages.filter((m) => m.level === level && (file === undefined || m.file === file)),
  };
}

/** Replaces one line of SETTINGS (found by how it starts) with other text. */
export function settingsWith(start: string, replacement: string): string {
  const lines = SETTINGS.split('\n');
  lines[settingsLine(start) - 1] = replacement;
  return lines.join('\n');
}
