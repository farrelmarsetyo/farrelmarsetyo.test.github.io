// The real my-site/ folder must always load without a mistake.
// (Warnings and TODOs are allowed: they are printed by the build.)

import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_WORDING, SETTING_NAMES } from './defaults.ts';
import { loadSite } from './loadSite.ts';
import { formatReport } from './report.ts';
import { camelToKebab } from './text.ts';

const DIR = resolve(__dirname, '../../my-site');

describe('the real my-site folder', () => {
  it('loads with zero mistakes', async () => {
    const { site, messages } = await loadSite(DIR, {
      cacheDir: mkdtempSync(join(tmpdir(), 'site-images-')),
    });
    const errors = messages.filter((m) => m.level === 'error');
    if (errors.length > 0) throw new Error(formatReport(messages, site));
    expect(errors).toEqual([]);

    // Nothing that says TODO reaches the site.
    const { wording: _wording, ...content } = site;
    void _wording;
    expect(JSON.stringify(content)).not.toMatch(/\bTODO\b/);

    // The page about the simulation keeps saying what the model is and is not.
    const text = site.pages.aboutThisSimulation.html.toLowerCase();
    expect(text).toContain('one bead per residue');
    expect(text).toContain('known final structure');
    expect(text).toContain('does not predict');
    expect(text).toContain('not real time');
    expect(text).toContain('rmsd');
    expect(text).toContain('% folded');
  });

  /** The lines that start with # directly above each line that starts a setting or a group. */
  function notesAbove(file: string): Map<string, string> {
    const notes = new Map<string, string>();
    let block: string[] = [];
    for (const line of readFileSync(join(DIR, file), 'utf8').split('\n')) {
      if (line.startsWith('#')) block.push(line.replace(/^#\s?/, ''));
      else if (/^[a-z][a-z-]*:/.test(line)) {
        notes.set(line.slice(0, line.indexOf(':')), block.join(' '));
        block = [];
      } else if (line.trim() === '') {
        // An empty line between a note and its setting is fine.
      } else if (!/^\s/.test(line)) block = [];
    }
    return notes;
  }

  it('every setting in settings.yml is there, with a note above it that says which values are allowed', () => {
    const notes = notesAbove('settings.yml');
    expect([...notes.keys()].sort()).toEqual([...SETTING_NAMES].sort());
    for (const [name, note] of notes) {
      expect(note.length, `the note above "${name}"`).toBeGreaterThan(30);
      expect(note, `the note above "${name}"`).toMatch(/Allowed: /);
    }
  });

  it('every group in wording.yml has a note above it that says where its words appear', () => {
    const notes = notesAbove('wording.yml');
    expect([...notes.keys()].sort()).toEqual(Object.keys(DEFAULT_WORDING).map(camelToKebab).sort());
    for (const [group, note] of notes) expect(note.length, `the note above "${group}"`).toBeGreaterThan(30);
  });

  it('START-HERE.md names only files, folders and settings that exist', () => {
    const guide = readFileSync(join(DIR, 'START-HERE.md'), 'utf8');
    // Settings written as `name:` in the guide.
    const known = new Set<string>([...SETTING_NAMES, 'title', 'type', 'date', 'summary', 'role', 'links', 'image', 'pdbId', 'featured', 'authors', 'venue', 'name', 'show', 'section', 'background', 'text', 'muted', 'line', 'accent']);
    for (const [, name] of guide.matchAll(/`([A-Za-z-]+):`/g)) expect(known.has(name), `"${name}:" in START-HERE.md`).toBe(true);
    // Templates it tells Farrel to copy.
    for (const [, template] of guide.matchAll(/`(project|igem|publication|talk|award)\.md`/g)) {
      expect(() => readFileSync(join(DIR, '_templates', `${template}.md`)), template).not.toThrow();
    }
    // The values it offers for the settings with a fixed choice are the real ones.
    for (const value of ['commit-mono', 'ibm-plex-mono', 'jetbrains-mono', 'trp-cage', 'villin', 'protein-g', 'ubiquitin']) expect(guide).toContain(`\`${value}\``);
  });

  it('START-HERE.md says what is public, explains every sign of a run, and gives re-run steps to the last click', () => {
    const guide = readFileSync(join(DIR, 'START-HERE.md'), 'utf8').replace(/\s+/g, ' ');
    // TODO hides a thing from the site, not from github.com: a free account can only publish a public repository.
    expect(guide).toContain('The site hides things; GitHub does not.');
    expect(guide).toContain('Never type or upload anything here that must stay private');
    expect(guide).toContain("Don't park anything private behind a TODO.");
    // The four signs a line of the Actions list can carry.
    for (const sign of ['a yellow circle', 'a green tick', 'a red cross', 'a grey sign']) expect(guide).toContain(sign);
    // First time: a private repository offers no Source; and the re-run needs its confirming click, on the newest run.
    expect(guide).toContain('the repository is private');
    expect(guide).toContain('**Change visibility**');
    expect(guide).toContain('then click the green **Re-run jobs** button in the small window');
    expect(guide).toContain('title of the **top** line with a red cross');
    // The tasks a reviewer looked for and did not find.
    for (const heading of ['## Add a talk or an award', '## Remove or hide an item', '## Choose the theme visitors see first']) expect(guide).toContain(heading);
    // The examples it gives are files that exist.
    for (const [, file] of guide.matchAll(/`((?:projects|publications|talks-and-awards)\/[a-z0-9-]+\.md)`/g)) {
      expect(() => readFileSync(join(DIR, file)), file).not.toThrow();
    }
  });

  it('no file that came with the site carries a hint inside a value: a value is TODO or the real thing', () => {
    for (const folder of ['projects', 'publications', 'talks-and-awards']) {
      for (const name of readdirSync(join(DIR, folder))) {
        const lines = readFileSync(join(DIR, folder, name), 'utf8').split('\n');
        const end = lines.indexOf('---', 1);
        for (const line of lines.slice(1, end)) {
          // "role: TODO (your role in the team)" would be published as "Wet Lab Leader (your role in the team)".
          if (/\bTODO\b/.test(line) && !line.trimStart().startsWith('#')) expect(line.trim(), `${folder}/${name}`).toMatch(/^[A-Za-z][\w -]*: TODO$/);
        }
      }
    }
  });
});
