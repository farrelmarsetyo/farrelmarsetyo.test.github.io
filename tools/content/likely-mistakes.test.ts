// The mistakes Farrel is most likely to make while editing my-site/ on
// github.com. Each one must produce a message that names the file and the
// line and says, in plain words, what is wrong and how to fix it.
//
// If you change the wording of a message, change the phrases here too, and
// keep them plain: these are read by someone who does not program.

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { PROJECT, SETTINGS, loadTestSite, settingsLine, settingsWith, wordingYaml } from './testSite.ts';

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
    // A missing photo is left out of the menu column, and the message says so.
    expect(warning.text).toContain('No photo is shown for now.');
    expect(warning.text).not.toContain('grey placeholder');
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

  it('keeps a # in the middle of a title, a summary, a tagline or a label', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: Project #1 results\ntype: project\ndate: 2025\nsummary: We came in as team #12 of 40'),
      'settings.yml': settingsWith('tagline:', 'tagline: Student #1 fan of proteins'),
      'wording.yml': wordingYaml().replace(/^  back: .*$/m, '  back: Back to list #top'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    const project = site.site.items.find((i) => i.slug === 'a-project')!;
    expect(project.title).toBe('Project #1 results');
    expect(project.summary).toBe('We came in as team #12 of 40');
    expect(site.site.settings.tagline).toBe('Student #1 fan of proteins');
    expect(site.site.wording.content.back).toBe('Back to list #top');
  });

  it('explains a value that starts with a # and has no quotes', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: #1 in the track\ntype: project\ndate: 2025\nsummary: #winning'),
      'wording.yml': wordingYaml().replace(/^  back: .*$/m, '  back: #Back'),
    });
    const [error] = site.of('error', 'projects/a-project.md');
    expect(error.line).toBe(2);
    expect(error.text).toContain('the value of "title" starts with a #');
    expect(error.text).toContain('is read as a note, so nothing is left of it');
    expect(error.text).toContain('title: "#1 in the track"');
    const [summary] = site.of('warning', 'projects/a-project.md');
    expect(summary.line).toBe(5);
    expect(summary.text).toContain('summary: "#winning"');
    const [label] = site.of('warning', 'wording.yml');
    expect(label.text).toContain('back: "#Back"');
    expect(label.text).toContain('I\'m using the built-in wording "Back"');
    expect(site.site.wording.content.back).toBe('Back');
  });

  it('still reads a note after a value in quotes, and keeps # inside a web address', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: "A project" # my favourite\ntype: project\ndate: 2025\nlinks:\n  Wiki: https://example.org/team#results'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    const project = site.site.items[0];
    expect(project.title).toBe('A project');
    expect(project.links[0].href).toBe('https://example.org/team#results');
  });

  it('says so when a note is written after a value instead of on a line of its own', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: A project # my favourite\ntype: project\ndate: 2025'),
      'settings.yml': settingsWith('menu-width:', 'menu-width: 320 # a bit wider').replace('    name: iGEM', '    name: iGEM # competition'),
      'wording.yml': wordingYaml().replace(/^  back: .*$/m, '  back: Back # the arrow'),
    });
    expect(site.of('error')).toEqual([]);
    // The words are kept (a # inside a text is allowed) ...
    expect(site.site.items[0].title).toBe('A project # my favourite');
    expect(site.site.wording.content.back).toBe('Back # the arrow');
    // ... and each place gets a message that says both ways out.
    const [title] = site.of('warning', 'projects/a-project.md');
    expect(title.line).toBe(2);
    expect(title.text).toContain('the value of "title" is read as "A project # my favourite"');
    expect(title.text).toContain('only a line that starts with # is a note');
    expect(title.text).toContain('If "my favourite" was a note for yourself, move it to a line of its own that starts with #');
    expect(title.text).toContain('put the whole value in double quotes');
    const settings = site.of('warning', 'settings.yml');
    const menuName = settings.find((m) => m.text.includes('"iGEM # competition"'))!;
    expect(menuName.line).toBe(settingsLine('name: iGEM'));
    expect(menuName.text).toContain('If "competition" was a note for yourself');
    // A number with a note after it: first why, then what is used instead.
    const width = settings.filter((m) => m.line === settingsLine('menu-width:'));
    expect(width).toHaveLength(2);
    expect(width[0].text).toContain('If "a bit wider" was a note for yourself');
    expect(width[1].text).toContain('"menu-width" is "320 # a bit wider", but it has to be a whole number from 220 to 420');
    expect(site.site.settings.layout.menuWidth).toBe(300);
    const [label] = site.of('warning', 'wording.yml');
    expect(label.text).toContain('the value of "back" is read as "Back # the arrow"');
  });

  it('says nothing about a # once the value is in quotes', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: "Sample # 3 of the series"\ntype: project\ndate: 2025'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    expect(site.site.items[0].title).toBe('Sample # 3 of the series');
  });

  it('names the label when a label has a colon in it', async () => {
    const site = await loadTestSite({
      'wording.yml': wordingYaml().replace(/^  back: .*$/m, '  back: Back: to the list'),
    });
    const [error] = site.of('error', 'wording.yml');
    expect(error.text).toContain('the label "back" contains a colon followed by a space');
    expect(error.text).toContain('back: "Back: to the list"');
    expect(error.text).not.toContain('the back contains');
  });

  it('explains a label that starts with a bracket', async () => {
    for (const typed of ['[Back]', '{back}']) {
      const site = await loadTestSite({
        'wording.yml': wordingYaml().replace(/^  back: .*$/m, `  back: ${typed}`),
      });
      expect(site.of('error')).toEqual([]);
      const warnings = site.of('warning', 'wording.yml');
      expect(warnings).toHaveLength(1);
      expect(warnings[0].text).toContain('the label "content: back" starts with');
      expect(warnings[0].text).toContain(`starts with ${typed[0]} and has no quotes around it`);
      expect(warnings[0].text).toContain(`back: "${typed}"`);
      expect(warnings[0].text).toContain('I\'m using the built-in wording "Back"');
      expect(warnings[0].text).not.toMatch(/mapping|sequence|scalar|flow|YAML/i);
      expect(site.site.wording.content.back).toBe('Back');
    }
  });

  it('explains a label that starts with a bracket and goes on as text', async () => {
    const site = await loadTestSite({
      'wording.yml': wordingYaml().replace(/^  browser-title: .*$/m, '  browser-title: {page} by {name}'),
    });
    const [error] = site.of('error', 'wording.yml');
    expect(error.text).toContain('the value starts with {');
    expect(error.text).toContain('browser-title: "{page} by {name}"');
  });

  it('points at the line that lost its spaces, not at the one after it', async () => {
    const site = await loadTestSite({
      'settings.yml': SETTINGS.replace('  GitHub: https://github.com/example\n', 'GitHub: https://github.com/example\n  Scholar: https://scholar.google.com/x\n'),
    });
    const [error] = site.of('error');
    expect(site.of('error')).toHaveLength(1);
    expect(error.file).toBe('settings.yml');
    expect(error.line).toBe(settingsLine('GitHub:'));
    expect(error.text).toContain('the line "GitHub: https://github.com/example" starts with no spaces');
    expect(error.text).toContain('the lines above and below it start with 2 spaces');
    expect(error.text).toContain('Put 2 spaces at the start of that line');
  });

  it('points at a menu line that lost its spaces', async () => {
    const line = settingsLine('name: Research');
    const site = await loadTestSite({ 'settings.yml': settingsWith('name: Research', 'name: Research') });
    const [error] = site.of('error');
    expect(error.line).toBe(line);
    expect(error.text).toContain('the line "name: Research" starts with no spaces');
    expect(error.text).toContain('Put 4 spaces at the start of that line');
  });

  it('explains a menu block that lost its dash', async () => {
    const line = settingsLine('- section: igem');
    const site = await loadTestSite({
      'settings.yml': settingsWith('- section: igem', '    section: igem'),
      'projects/an-igem.md': item('title: An iGEM year\ntype: igem\ndate: 2024'),
    });
    expect(site.of('error')).toEqual([]);
    const warnings = site.of('warning', 'settings.yml');
    expect(warnings.map((w) => w.line)).toEqual([line]);
    expect(warnings[0].text).toContain('has a second "section" line, so two blocks have run together');
    expect(warnings[0].text).toContain('A new block has to start with a dash');
    expect(warnings[0].text).toContain('- section: igem');
    // Both sections are still in the menu, under their own names.
    const menu = site.site.settings.menu;
    expect(menu.find((m) => m.id === 'publications')!.name).toBe('Publications');
    expect(menu.find((m) => m.id === 'igem')).toMatchObject({ name: 'iGEM', visible: true });
  });

  it('explains two name lines in one menu block', async () => {
    const line = settingsLine('name: Research');
    const site = await loadTestSite({
      'settings.yml': settingsWith('name: Research', '    name: Research\n    name: Science'),
    });
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(line + 1);
    expect(warning.text).toContain('this block of the menu has two "name" lines');
    expect(site.site.settings.menu.find((m) => m.id === 'research')!.name).toBe('Science');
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

  it('says "write only the id" when the address of the entry was pasted as pdbId', async () => {
    for (const pasted of ['https://www.rcsb.org/structure/1UBQ', '1ubq.cif']) {
      const site = await loadTestSite({
        'projects/a-project.md': PROJECT.replace('summary:', `pdbId: ${pasted}\nsummary:`),
      });
      const [warning] = site.of('warning');
      expect(warning.line, pasted).toBe(5);
      expect(warning.text, pasted).toContain('Write only the id: pdbId: 1UBQ');
      // The button is named as it is labelled on the site (my-site/wording.yml, show-structure).
      expect(warning.text, pasted).toContain('"Show structure" button');
      expect(site.site.items[0].pdbId).toBeNull();
    }
  });

  it('takes a pdbId in small letters or in the long form, like the molecule viewer does', async () => {
    for (const typed of ['1ubq', 'pdb_00001ubq']) {
      const site = await loadTestSite({
        'projects/a-project.md': PROJECT.replace('summary:', `pdbId: ${typed}\nsummary:`),
      });
      expect(site.of('warning'), typed).toEqual([]);
      expect(site.site.items[0].pdbId, typed).toBe('1UBQ');
    }
  });

  it('warns about a link into the molecule viewer whose id cannot be a PDB id', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT + '\nSee [the structure](/view/ubiquitin/) and [this one](/research/?view=1UB), but [this](/view/1ubq/) is fine, and so is [the empty viewer](/view/).\n',
    });
    const warnings = site.of('warning');
    expect(warnings).toHaveLength(2);
    expect(warnings[0].file).toBe('projects/a-project.md');
    expect(warnings[0].text).toContain('the text links to /view/ubiquitin/, but "ubiquitin" isn\'t a PDB id');
    expect(warnings[0].text).toContain('like /view/1UBQ/');
    expect(warnings[1].text).toContain('"1UB" isn\'t a PDB id');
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
