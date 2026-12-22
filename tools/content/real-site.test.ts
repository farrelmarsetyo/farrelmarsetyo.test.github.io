// The real my-site/ folder must always load without a mistake.
// (Warnings and TODOs are allowed: they are printed by the build.)

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSite } from './loadSite.ts';
import { formatReport } from './report.ts';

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
});
