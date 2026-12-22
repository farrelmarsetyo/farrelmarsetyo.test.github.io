// The mistakes Farrel is most likely to make while editing my-site/ on
// github.com. Each one must produce a message that names the file and the
// line and says, in plain words, what is wrong and how to fix it.
//
// If you change the wording of a message, change the phrases here too, and
// keep them plain: these are read by someone who does not program.

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './defaults';
import { PROJECT, SETTINGS, loadTestSite, settingsLine, settingsWith } from './testSite';

const item = (details: string, text = 'Some text.') => `---\n${details}\n---\n\n${text}\n`;

describe('likely mistakes: dates', () => {
  it('explains a date it cannot read', async () => {
    const site = await loadTestSite({
      'projects/igem-2025.md': item('title: iGEM 2025\ntype: igem\ndate: Oct 25'),
    });
    const [error] = site.of('error');
    expect(site.of('error')).toHaveLength(1);
    expect(error.file).toBe('projects/igem-2025.md');
    expect(error.line).toBe(4);
    expect(error.text).toBe(
      'the date "Oct 25" isn\'t a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).',
    );
    expect(site.site.items.find((i) => i.slug === 'igem-2025')).toBeUndefined();
  });

  it('explains a date that does not exist', async () => {
    const site = await loadTestSite({
      'projects/x.md': item('title: X\ntype: project\ndate: 2025-02-30'),
    });
    const [error] = site.of('error', 'projects/x.md');
    expect(error.line).toBe(4);
    expect(error.text).toContain('the date "2025-02-30" doesn\'t exist');
    expect(error.text).toContain('February 2025 has 28 days');
    expect(error.text).toContain('Write it like 2025-10-25');
  });

  it('explains a month that does not exist', async () => {
    const site = await loadTestSite({
      'projects/x.md': item('title: X\ntype: project\ndate: 2025-25-10'),
    });
    expect(site.of('error', 'projects/x.md')[0].text).toContain('months go from 01 to 12');
  });

  it('accepts the three ways of writing a date', async () => {
    const site = await loadTestSite({
      'projects/a.md': item('title: A\ntype: project\ndate: 2025-10-25'),
      'projects/b.md': item('title: B\ntype: project\ndate: 2025-10'),
      'projects/c.md': item('title: C\ntype: project\ndate: 2025'),
    });
    expect(site.of('error')).toEqual([]);
    const display = (slug: string) => site.site.items.find((i) => i.slug === slug)!.date.display;
    expect(display('a')).toBe('25 October 2025');
    expect(display('b')).toBe('October 2025');
    expect(display('c')).toBe('2025');
  });
});

describe('likely mistakes: pictures', () => {
  it('warns about a missing picture and shows a placeholder', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'image: xyz.jpg\nsummary:'),
    });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(5);
    expect(warning.text).toContain('I couldn\'t find images/xyz.jpg.');
    expect(warning.text).toContain('Check the spelling, including capital letters and .jpg/.png');
    expect(warning.text).toContain('Showing a grey placeholder for now.');
    expect(site.site.items[0].image).toEqual({ kind: 'placeholder', alt: 'No picture yet' });
  });

  it('suggests the picture that was probably meant', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'image: team.jpg\nsummary:'),
      'images/Team.JPG': 'x',
    });
    expect(site.of('warning', 'projects/a-project.md')[0].text).toContain('Did you mean "Team.JPG"?');
  });

  it('warns about a missing photo in settings.yml', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('photo:', 'photo: me.jpg') });
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('photo:'));
    expect(warning.text).toContain('your photo is set to "me.jpg", but I couldn\'t find images/me.jpg');
    expect(site.site.settings.photo).toEqual({ kind: 'placeholder', alt: 'No picture yet' });
  });
});

describe('likely mistakes: spaces, tabs, colons and quotes', () => {
  it('explains broken indentation in settings.yml', async () => {
    const line = settingsLine('show: yes');
    const site = await loadTestSite({ 'settings.yml': settingsWith('show: yes', '   show: yes') });
    const errors = site.of('error');
    expect(errors).toHaveLength(1);
    expect(errors[0].file).toBe('settings.yml');
    expect(errors[0].line).toBe(line);
    expect(errors[0].text).toContain('the line "show: yes" starts with 3 spaces');
    expect(errors[0].text).toContain('the line above it starts with 4 spaces');
    expect(errors[0].text).toContain('Add or remove spaces at the start');
    // No programmer wording from the YAML library.
    expect(errors[0].text).not.toMatch(/mapping|sequence|scalar|indicator|YAML/i);
    // The site still loads, with the built-in settings.
    expect(site.site.settings.layout.menuWidth).toBe(DEFAULT_SETTINGS['menu-width']);
  });

  it('explains a line that is indented too far', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('GitHub:', '   GitHub: https://github.com/example'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('GitHub:'));
    expect(error.text).toContain('starts with 3 spaces, but the line above it starts with 2 spaces');
  });

  it('explains a Tab character', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('Email:', '\tEmail: person@example.com'),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('settings.yml');
    expect(error.line).toBe(settingsLine('Email:'));
    expect(error.text).toContain('starts with a Tab');
    expect(error.text).toContain('only understands spaces');
    expect(error.text).toContain('space bar');
  });

  it('explains broken indentation in the details of a content file', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025\nlinks:\n  Code: https://example.com\n   Paper: https://example.org',
      ),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('projects/a-project.md');
    expect(error.line).toBe(7);
    expect(error.text).toContain('the line "Paper: https://example.org" starts with 3 spaces');
    expect(error.text).toContain('the line above it starts with 2 spaces');
  });

  it('explains a colon in a title without quotes', async () => {
    const site = await loadTestSite({
      'projects/igem-2025.md': item('title: iGEM 2025: Gold Medal\ntype: igem\ndate: 2025'),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('projects/igem-2025.md');
    expect(error.line).toBe(2);
    expect(error.text).toContain('the title contains a colon followed by a space');
    expect(error.text).toContain('Put the whole text in double quotes');
    expect(error.text).toContain('title: "iGEM 2025: Gold Medal"');
  });

  it('accepts the same title once it is in quotes', async () => {
    const site = await loadTestSite({
      'projects/igem-2025.md': item('title: "iGEM 2025: Gold Medal"\ntype: igem\ndate: 2025'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.site.items.find((i) => i.slug === 'igem-2025')!.title).toBe('iGEM 2025: Gold Medal');
  });

  it('explains a quote that is never closed', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('name:', 'name: "Test Person') });
    const [error] = site.of('error');
    expect(error.line).toBe(1);
    expect(error.text).toContain('opens a quote (") that is never closed');
    expect(error.text).toContain('Add a matching "');
  });

  it('explains a value that starts with a special character', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary: One sentence.', 'summary: *Great* project'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(5);
    expect(error.text).toContain('the value starts with *');
    expect(error.text).toContain('summary: "*Great* project"');
  });

  it('explains a line that lost its two spaces', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('GitHub:', 'GitHub: https://github.com/example'),
    });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning');
    expect(warning.line).toBe(settingsLine('GitHub:'));
    expect(warning.text).toContain('I don\'t know a setting called "GitHub"');
    expect(warning.text).toContain('put two spaces at the start of the line');
  });
});

describe('likely mistakes: settings', () => {
  it('explains a colour without quotes', async () => {
    const line = settingsLine('accent: "#0b6e69"');
    const site = await loadTestSite({
      'settings.yml': settingsWith('accent: "#0b6e69"', '  accent: #123456'),
    });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning');
    expect(warning.file).toBe('settings.yml');
    expect(warning.line).toBe(line);
    expect(warning.text).toContain('the colour "accent" in colours-light has no quotes around it');
    expect(warning.text).toContain('accent: "#123456"');
    expect(warning.text).toContain('Using #0b6e69 for now');
    expect(site.site.settings.colours.light.accent).toBe('#0b6e69');
  });

  it('explains a colour that is not a hex code', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('accent: "#0b6e69"', '  accent: "teal"'),
    });
    const [warning] = site.of('warning');
    expect(warning.text).toContain('the colour "accent" in colours-light is "teal"');
    expect(warning.text).toContain('a # followed by 6 digits or letters from a to f');
    expect(site.site.settings.colours.light.accent).toBe('#0b6e69');
  });

  it('accepts short and capital hex colours', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('background: "#ffffff"', '  background: "#FFF"'),
    });
    expect(site.of('warning')).toEqual([]);
    expect(site.site.settings.colours.light.background).toBe('#ffffff');
  });

  it('warns about colours that are hard to read', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('muted: "#6a6f7a"', '  muted: "#dddddd"'),
    });
    const [warning] = site.of('warning');
    expect(warning.text).toContain('"muted" (#dddddd) is hard to read on the background');
    expect(site.site.settings.colours.light.muted).toBe('#dddddd');
  });

  it('suggests the setting that was probably meant', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('menu-width:', 'menu-widht: 400'),
    });
    expect(site.of('error')).toEqual([]);
    const warnings = site.of('warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].file).toBe('settings.yml');
    expect(warnings[0].line).toBe(settingsLine('menu-width:'));
    expect(warnings[0].text).toBe(
      'I don\'t know a setting called "menu-widht", so I\'m ignoring it. Did you mean "menu-width"?',
    );
    expect(site.site.settings.layout.menuWidth).toBe(300);
  });

  it('explains a number that is out of range', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('menu-width:', 'menu-width: 9000'),
    });
    const [warning] = site.of('warning');
    expect(warning.line).toBe(settingsLine('menu-width:'));
    expect(warning.text).toBe(
      '"menu-width" is 9000, but it has to be a whole number from 220 to 420. Using 300 for now.',
    );
    expect(site.site.settings.layout.menuWidth).toBe(300);
  });

  it('explains a number with letters in it', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('text-size:', 'text-size: 16px'),
    });
    const [warning] = site.of('warning');
    expect(warning.text).toContain('"text-size" is "16px"');
    expect(warning.text).toContain('a whole number from 14 to 18');
    expect(warning.text).toContain('Using 15 for now');
  });

  it('explains a value that is not in the allowed list', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('font:', 'font: jetbrains') });
    const [warning] = site.of('warning');
    expect(warning.text).toContain('"font" is "jetbrains"');
    expect(warning.text).toContain('commit-mono, ibm-plex-mono and jetbrains-mono');
    expect(warning.text).toContain('Did you mean "jetbrains-mono"?');
    expect(warning.text).toContain('Using commit-mono for now');
    expect(site.site.settings.font).toBe('commit-mono');
  });

  it('warns about a missing setting and uses the default', async () => {
    const site = await loadTestSite({ 'settings.yml': SETTINGS.replace('heat: 15\n', '') });
    const [warning] = site.of('warning');
    expect(warning.text).toContain('the setting "heat" is missing, so I\'m using 15');
    expect(site.site.settings.protein.heat).toBe(15);
  });

  it('reads yes/no, true/false and on/off the same way', async () => {
    for (const [word, expected] of [
      ['no', false],
      ['No', false],
      ['false', false],
      ['off', false],
      ['yes', true],
      ['TRUE', true],
      ['on', true],
    ] as const) {
      const site = await loadTestSite({
        'settings.yml': settingsWith('challenge:', `challenge: ${word}`),
      });
      expect(site.of('warning')).toEqual([]);
      expect(site.site.settings.protein.challenge).toBe(expected);
    }
    const site = await loadTestSite({ 'settings.yml': settingsWith('challenge:', 'challenge: maybe') });
    expect(site.of('warning')[0].text).toContain('"challenge" is "maybe", but it has to be yes or no');
  });

  it('maps protein names to PDB entries', async () => {
    for (const [name, id] of [
      ['trp-cage', '1L2Y'],
      ['villin', '1YRF'],
      ['protein-g', '1PGB'],
      ['ubiquitin', '1UBQ'],
      ['1ubq', '1UBQ'],
    ]) {
      const site = await loadTestSite({ 'settings.yml': settingsWith('protein:', `protein: ${name}`) });
      expect(site.of('warning')).toEqual([]);
      expect(site.site.settings.protein.default).toBe(id);
    }
    const site = await loadTestSite({ 'settings.yml': settingsWith('protein:', 'protein: ubiquitn') });
    expect(site.of('warning')[0].text).toContain('Did you mean "ubiquitin"?');
    expect(site.site.settings.protein.default).toBe('1YRF');
  });

  it('reports a missing settings.yml without crashing', async () => {
    const site = await loadTestSite({ 'settings.yml': null });
    expect(site.of('error')).toHaveLength(1);
    expect(site.of('error')[0].text).toContain('this file is missing');
    expect(site.site.settings.name).toBe(DEFAULT_SETTINGS.name);
  });
});

describe('likely mistakes: content files', () => {
  it('suggests the type that was probably meant', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('type: project', 'type: projects'),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('projects/a-project.md');
    expect(error.line).toBe(3);
    expect(error.text).toContain('the type "projects" isn\'t one I know. Did you mean "project"?');
    expect(error.text).toContain('project, igem, publication, talk, award');
  });

  it('explains a missing title', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('title: A project\n', ''),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('projects/a-project.md');
    expect(error.text).toContain('there is no title');
    expect(error.text).toContain('title: The name of the project');
  });

  it('explains a missing type and a missing date', async () => {
    const site = await loadTestSite({ 'projects/a-project.md': item('title: A project') });
    const texts = site.of('error', 'projects/a-project.md').map((m) => m.text);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('there is no type');
    expect(texts[1]).toContain('there is no date');
  });

  it('explains two files with the same name', async () => {
    const site = await loadTestSite({ 'publications/a-project.md': PROJECT });
    const [error] = site.of('error');
    expect(error.file).toBe('publications/a-project.md');
    expect(error.text).toContain('has the same name as projects/a-project.md');
    expect(error.text).toContain('Rename one of them');
  });

  it('explains a file without its details block', async () => {
    const site = await loadTestSite({ 'projects/a-project.md': 'Just some text.\n' });
    const [error] = site.of('error');
    expect(error.line).toBe(1);
    expect(error.text).toContain('doesn\'t start with its details');
    expect(error.text).toContain('_templates');
  });

  it('explains a details block that never ends', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': '---\ntitle: X\ntype: project\ndate: 2025\n\nText.\n',
    });
    expect(site.of('error')[0].text).toContain('never end');
  });

  it('suggests the detail that was probably meant', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'sumary:'),
    });
    const [warning] = site.of('warning');
    expect(warning.line).toBe(5);
    expect(warning.text).toContain('I don\'t know a detail called "sumary"');
    expect(warning.text).toContain('Did you mean "summary"?');
  });

  it('explains a pdbId that is not four characters', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'pdbId: ubiquitin\nsummary:'),
    });
    const [warning] = site.of('warning');
    expect(warning.line).toBe(5);
    expect(warning.text).toContain('the pdbId "ubiquitin" isn\'t a PDB id');
    expect(warning.text).toContain('exactly 4 characters');
    expect(site.site.items[0].pdbId).toBeNull();
  });

  it('explains a link that is not an address', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'links:\n  Paper: see my email\nsummary:'),
    });
    const [warning] = site.of('warning');
    expect(warning.line).toBe(6);
    expect(warning.text).toContain('the link "Paper" has the address "see my email"');
    expect(warning.text).toContain('https://');
  });

  it('ignores files that are not .md, with a warning', async () => {
    const site = await loadTestSite({ 'projects/notes.txt': 'hello' });
    expect(site.of('warning', 'projects/notes.txt')[0].text).toContain('doesn\'t end in .md');
  });
});
