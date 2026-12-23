// The mistakes Farrel is most likely to make while editing my-site/ on
// github.com. Each one must produce a message that names the file and the
// line and says, in plain words, what is wrong and how to fix it.
//
// If you change the wording of a message, change the phrases here too, and
// keep them plain: these are read by someone who does not program.

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTING_NAMES } from './defaults.ts';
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
    // It says how many spaces the line needs, from the lines that are like it.
    expect(errors[0].text).toContain('the other lines like it under "menu" start with 4 spaces');
    expect(errors[0].text).toContain('Make this line start with exactly 4 spaces too (space bar, not Tab)');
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
    expect(error.text).toContain('starts with 3 spaces, but it has to line up with the line above it ("Email: person@example.com"), which starts with 2 spaces');
    expect(error.text).toContain('Make it start with exactly 2 spaces');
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
    expect(error.text).toContain('it has to line up with the line above it ("Code: https://example.com"), which starts with 2 spaces');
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

// Found by following START-HERE.md literally and by making, on purpose, every
// slip in the list of "mistakes Farrel will make". Each one names the file and
// the line, says what is wrong and how to fix it, and never crashes.
describe('likely mistakes: dates written the everyday way', () => {
  const dateError = async (date: string) => {
    const site = await loadTestSite({ 'projects/x.md': item(`title: X\ntype: project\ndate: ${date}`) });
    const errors = site.of('error', 'projects/x.md');
    expect(errors, date).toHaveLength(1);
    expect(errors[0].line, date).toBe(4);
    return errors[0].text;
  };

  it('turns a day-first date round', async () => {
    expect(await dateError('25/10/2025')).toBe(
      'the date "25/10/2025" isn\'t written in a way I can read. Dates go year first, with hyphens: write it as 2025-10-25',
    );
    expect(await dateError('25-10-2025')).toContain('write it as 2025-10-25');
    expect(await dateError('2025/10/25')).toContain('write it as 2025-10-25');
  });

  it('offers both readings when day and month could be either', async () => {
    const text = await dateError('05/10/2025');
    expect(text).toContain('2025-10-05 (if you mean 5 October)');
    expect(text).toContain('2025-05-10 (if you mean 10 May)');
  });

  it('reads the name of a month', async () => {
    expect(await dateError('October 2025')).toContain('write it as 2025-10');
    expect(await dateError('25 Oct 2025')).toContain('write it as 2025-10-25');
    expect(await dateError('October 25, 2025')).toContain('write it as 2025-10-25');
  });

  it('explains a month and a day that do not exist', async () => {
    expect(await dateError('2025-13-40')).toContain('has month 13, but months go from 01 to 12');
  });

  it('still says plainly when it has no idea', async () => {
    expect(await dateError('last autumn')).toBe(
      'the date "last autumn" isn\'t a date I can read. Write it like 2025-10-25 (or 2025-10, or just 2025).',
    );
  });
});

describe('likely mistakes: spaces and dashes, part two', () => {
  it('points at a setting that has spaces in front of it, past the notes above it', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('menu-width:', '\n# Width of the menu column.\n  menu-width: 300'),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('settings.yml');
    expect(error.line).toBe(settingsLine('menu-width:') + 2);
    expect(error.text).toBe(
      'the line "menu-width: 300" starts with 2 spaces, but it has to line up with the line above it ("menu-side: left"), which starts with no spaces. Delete the spaces at the start of the line.',
    );
  });

  it('explains a bio whose text lost its two spaces', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio: >\nI study medicine in Yogyakarta, and\n  I do research.'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('bio:') + 1);
    expect(error.text).toContain('belongs to the text of "bio" above it');
    expect(error.text).toContain('Put 2 spaces at the start of this line');
  });

  it('explains a bio that lost its > sign', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio:\n  I study medicine in Yogyakarta. My research: genomics\n  and structural biology.'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('bio:'));
    expect(error.text).toContain('the first line needs a > after the colon');
    expect(error.text).toContain('bio: >');
  });

  it('explains a first detail that starts with spaces', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('  title: A project\ntype: project\ndate: 2025'),
    });
    const [error] = site.of('error');
    expect(error.file).toBe('projects/a-project.md');
    expect(error.line).toBe(2);
    expect(error.text).toContain('the line "title: A project" starts with 2 spaces');
    expect(error.text).toContain('Delete the spaces at the start of that line');
  });

  it('explains a line of a list that has no dash', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('featured:', 'featured:\n  - projects/a-project.md\n  projects/other.md'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('featured:') + 2);
    expect(error.text).toBe(
      'the line "projects/other.md" is part of a list, and every entry of a list starts with a dash and a space. Write it like this, with 2 spaces in front:  - projects/other.md',
    );
  });

  it('explains a featured list without any dashes', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('featured:', 'featured:\n  projects/a-project.md\n  projects/other.md'),
    });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('featured:'));
    expect(warning.text).toContain('don\'t start with a dash');
    expect(warning.text).toContain('- projects/igem-2025.md');
  });

  it('explains a dash with no space after it', async () => {
    const site = await loadTestSite({
      'settings.yml': SETTINGS.replace('  - section: research', '  -section: research'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('- section: research'));
    expect(error.text).toContain('there is no space after the dash');
    expect(error.text).toContain('- section: research');
  });

  it('explains a colon with no space after it', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title:A project\ntype: project\ndate: 2025'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(2);
    expect(error.text).toBe(
      'on the line "title:A project" there is no space after the colon, so I can\'t tell the name from the value. Write it like this: title: A project',
    );
  });

  it('explains a link with no space after its colon', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'links:\n  Code:https://github.com/example/x\nsummary:'),
    });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.text).toContain('has no space after its first colon');
    expect(warning.text).toContain('Code: https://github.com/example/x');
  });

  it('says a link that lost its spaces belongs under links, whatever its name looks like', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'links:\nCode: https://github.com/example/x\nsummary:'),
    });
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(6);
    expect(warning.text).toContain('I don\'t know a detail called "Code"');
    expect(warning.text).toContain('put two spaces at the start of the line so it sits under "links"');
    expect(warning.text).not.toContain('Did you mean');
  });

  it('reads spaces pasted from Word as ordinary spaces', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title:\u00a0A project\ntype: project\ndate: 2025\nlinks:\n\u00a0\u00a0Code: https://github.com/example/x'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    expect(site.site.items[0].title).toBe('A project');
    expect(site.site.items[0].links).toHaveLength(1);
  });

  it('warns about two links with the same name', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('GitHub:', '  GitHub: https://github.com/one\n  GitHub: https://github.com/two'),
    });
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('GitHub:') + 1);
    expect(warning.text).toContain('there are two links called "GitHub"');
  });
});

describe('likely mistakes: quotes pasted from Word or typed on a phone', () => {
  it('explains curly quotes around a title with a colon in it', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: \u201cG\u014d models: a short introduction\u201d\ntype: project\ndate: 2025'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(2);
    expect(error.text).toContain('the title is wrapped in curly quotes');
    expect(error.text).toContain('only knows straight quotes (")');
    expect(error.text).toContain('title: "G\u014d models: a short introduction"');
  });

  it('reads a colour in curly quotes, and says so', async () => {
    const site = await loadTestSite({
      'settings.yml': SETTINGS.replace('accent: "#0b6e69"', 'accent: \u201c#123456\u201d'),
    });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('accent:'));
    expect(warning.text).toContain('the value of "accent" is wrapped in curly quotes');
    expect(warning.text).toContain('I read it without them, as: #123456');
    expect(site.site.settings.colours.light.accent).toBe('#123456');
  });

  it('takes curly quotes off a title, and keeps them when they are inside straight ones', async () => {
    const plain = await loadTestSite({ 'projects/a-project.md': PROJECT.replace('title: A project', 'title: \u201cA project\u201d') });
    expect(plain.site.items[0].title).toBe('A project');
    expect(plain.of('warning', 'projects/a-project.md')[0].text).toContain('curly quotes');
    const kept = await loadTestSite({ 'projects/a-project.md': PROJECT.replace('title: A project', 'title: "\u201cA project\u201d"') });
    expect(kept.site.items[0].title).toBe('\u201cA project\u201d');
    expect(kept.of('warning')).toEqual([]);
  });

  it('leaves curly apostrophes inside a sentence alone', async () => {
    const site = await loadTestSite({ 'projects/a-project.md': PROJECT.replace('One sentence.', 'It\u2019s Farrel\u2019s project \u2013 in short\u2026') });
    expect(site.of('warning')).toEqual([]);
    expect(site.site.items[0].summary).toBe('It\u2019s Farrel\u2019s project \u2013 in short\u2026');
  });
});

describe('likely mistakes: files with the wrong name or in the wrong place', () => {
  it('explains an empty file', async () => {
    for (const empty of ['', '\n\n']) {
      const site = await loadTestSite({ 'projects/new.md': empty });
      const [error] = site.of('error', 'projects/new.md');
      expect(error.line).toBe(1);
      expect(error.text).toContain('this file is empty');
      expect(error.text).toContain('_templates');
      expect(error.text).toContain('Delete file');
    }
  });

  it('says how to rename a file saved with the wrong ending', async () => {
    const site = await loadTestSite({ 'projects/new.txt': PROJECT, 'projects/other.md.txt': PROJECT, 'projects/third': PROJECT });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning', 'projects/new.txt')[0].text).toContain('rename it to new.md ');
    expect(site.of('warning', 'projects/other.md.txt')[0].text).toContain('rename it to other.md ');
    expect(site.of('warning', 'projects/third')[0].text).toContain('rename it to third.md ');
    expect(site.of('warning', 'projects/third')[0].text).toContain('press the pencil');
    expect(site.site.items.map((i) => i.slug)).toEqual(['a-project']);
  });

  it('reads a file whose name ends in .MD', async () => {
    const site = await loadTestSite({ 'projects/shouting.MD': PROJECT.replace('A project', 'Another') });
    expect(site.of('error')).toEqual([]);
    expect(site.site.items.map((i) => i.path)).toContain('/research/shouting');
  });

  it('takes cv.PDF and CV.pdf as the CV', async () => {
    for (const name of ['cv.PDF', 'CV.pdf']) {
      const site = await loadTestSite({ 'files/cv.pdf': null, [`files/${name}`]: '%PDF-1.4 test' });
      expect(site.site.cv, name).toEqual({ url: `/files/${name}`, fileName: name });
      expect(site.messages.filter((m) => m.file.startsWith('files/')), name).toEqual([]);
    }
  });

  it('points at a CV with another name, of another kind or in another folder', async () => {
    const spaced = await loadTestSite({ 'files/cv.pdf': null, 'files/my cv.pdf': '%PDF-1.4 test' });
    expect(spaced.site.cv).toBeNull();
    expect(spaced.of('todo', 'files/')[0].text).toContain('I found files/my cv.pdf: if that is your CV, rename it to cv.pdf');

    const word = await loadTestSite({ 'files/cv.pdf': null, 'files/cv.docx': 'PK' });
    expect(word.site.cv?.fileName).toBe('cv.docx');
    expect(word.of('warning', 'files/cv.docx')[0].text).toContain('which is not a PDF');
    expect(word.of('warning', 'files/cv.docx')[0].text).toContain('name it cv.pdf');

    const named = await loadTestSite({ 'files/cv.pdf': null, 'files/My-CV-2026.docx': 'PK' });
    expect(named.site.cv).toBeNull();
    expect(named.of('todo', 'files/')[0].text).toContain('save it as a PDF');

    const lost = await loadTestSite({ 'files/cv.pdf': null, 'images/cv.pdf': '%PDF-1.4 test' });
    expect(lost.site.cv).toBeNull();
    expect(lost.of('todo', 'files/')[0].text).toContain('I found images/cv.pdf, but the CV has to be in the files folder');
  });

  it('says so when a template was filled in instead of copied', async () => {
    const site = await loadTestSite({
      '_templates/publication.md': item('# Copy this file.\ntitle: My first paper\ntype: publication\ndate: TODO'),
    });
    const [warning] = site.of('warning', '_templates/publication.md');
    expect(warning.line).toBe(3);
    expect(warning.text).toContain('this template has been filled in (its title is "My first paper")');
    expect(warning.text).toContain('into a new file in the publications folder');
    expect(site.site.items.map((i) => i.slug)).toEqual(['a-project']);
  });

  it('says which menu section an item goes to when its folder and its type disagree', async () => {
    const site = await loadTestSite({ 'publications/a-paper.md': PROJECT.replace('A project', 'A paper') });
    expect(site.of('error')).toEqual([]);
    const [note] = site.of('note', 'publications/a-paper.md');
    expect(note.text).toContain('is in the publications folder, but it says "type: project"');
    expect(note.text).toContain('shown under "Research"');
  });
});

// The remaining slips of the list: each is covered here in one line, so that
// the whole list can be read in this file.
describe('likely mistakes: the rest of the list', () => {
  it('a misspelt picture name: placeholder and "did you mean"', async () => {
    const site = await loadTestSite({
      'images/gel-photo.png': await picture(),
      'projects/a-project.md': PROJECT.replace('summary:', 'image: gel-foto.png\nsummary:'),
    });
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(5);
    expect(warning.text).toContain('Did you mean "gel-photo.png"?');
    expect(site.site.items[0].image?.kind).toBe('placeholder');
  });

  it('a photo straight from an iPhone, or a document in place of a picture: placeholder, and what to do', async () => {
    const site = await loadTestSite({
      'images/IMG_1234.HEIC': Buffer.from('00000018667479706865696300000000', 'hex'),
      'images/poster.pdf': '%PDF-1.4 test',
      'projects/a-project.md': PROJECT.replace('summary:', 'image: IMG_1234.HEIC\nsummary:') + '\n![The poster](poster.pdf)\n',
    });
    expect(site.of('error')).toEqual([]);
    const texts = site.of('warning', 'projects/a-project.md').map((m) => m.text);
    expect(texts.find((t) => t.includes('HEIC'))).toContain('save or export it as JPG');
    expect(texts.find((t) => t.includes('poster.pdf'))).toContain('is a document, not a picture');
    expect(site.site.items[0].image?.kind).toBe('placeholder');
  });

  it('an unknown setting is ignored, and the warning lists the settings there are', async () => {
    const site = await loadTestSite({ 'settings.yml': `${SETTINGS}background-music: yes\n` });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(SETTINGS.split('\n').length);
    expect(warning.text).toContain('I don\'t know a setting called "background-music", so I\'m ignoring it.');
    expect(warning.text).toContain('Delete the line, or check its spelling');
    expect(warning.text).toContain('menu-width');
  });

  it('a very large picture is made small, without a message', async () => {
    const site = await loadTestSite({
      'images/huge.png': await picture(6000, 4000),
      'projects/a-project.md': PROJECT.replace('summary:', 'image: huge.png\nsummary:'),
    });
    expect(site.of('warning')).toEqual([]);
    const image = site.site.items[0].image!;
    if (image.kind !== 'image') throw new Error('expected a resized picture, not a placeholder');
    expect(image.width).toBeLessThanOrEqual(1280);
    expect(Math.max(...image.variants.map((v) => v.width))).toBeLessThanOrEqual(1280);
  });

  it('a detail written twice: the later one is used', async () => {
    const site = await loadTestSite({ 'projects/a-project.md': PROJECT.replace('summary: One sentence.', 'summary: First.\nsummary: Second.') });
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(6);
    expect(warning.text).toBe('"summary" is written twice (also on line 5). I\'m using this one; delete the other.');
    expect(site.site.items[0].summary).toBe('Second.');
  });

  it('a setting written twice: the later one is used', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('heat:', 'heat: 15\nheat: 40') });
    expect(site.of('warning', 'settings.yml')[0].text).toContain('"heat" is written twice');
    expect(site.site.settings.protein.heat).toBe(40);
  });

  it('a web address without https:// is completed', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('GitHub:', '  GitHub: github.com/example') });
    expect(site.of('warning')).toEqual([]);
    expect(site.site.settings.links.find((l) => l.name === 'GitHub')?.href).toBe('https://github.com/example');
  });

  it('a setting that was deleted falls back, and the message shows the line to add', async () => {
    const site = await loadTestSite({ 'settings.yml': SETTINGS.replace('heat: 15\n', '') });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning', 'settings.yml')[0].text).toBe(
      'the setting "heat" is missing, so I\'m using 15. To choose it yourself, add a line like this: heat: 15',
    );
    expect(site.site.settings.protein.heat).toBe(15);
  });

  it('a label that was deleted falls back, and the message shows the line to add', async () => {
    const site = await loadTestSite({ 'wording.yml': wordingYaml().replace(/\n  download-cv: .*/, '') });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'wording.yml');
    expect(warning.text).toContain('is missing the label: download-cv');
    expect(warning.text).toContain('download-cv: Download CV');
    expect(site.site.wording.content.downloadCv).toBe('Download CV');
  });

  it('a menu section misspelt: skipped, with the one that was meant', async () => {
    const site = await loadTestSite({ 'settings.yml': SETTINGS.replace('- section: publications', '- section: publication') });
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('- section: publications'));
    expect(warning.text).toContain('the menu has a section called "publication", which doesn\'t exist');
    expect(warning.text).toContain('Did you mean "publications"?');
    expect(warning.text).toContain('change its "name" line instead');
  });

  it('a featured item that does not exist: skipped, with the one that was meant', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('featured:', 'featured:\n  - projects/a-projekt.md') });
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('featured:') + 1);
    expect(warning.text).toContain('"featured" lists "projects/a-projekt.md", but there is no such file. Did you mean "projects/a-project.md"?');
    expect(site.site.featured).toEqual([]);
  });

  it('a hidden section that has items: they have no page, and a featured one says why', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('featured:', 'featured:\n  - projects/a-project.md').replace('name: Research\n    show: yes', 'name: Research\n    show: no'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.site.settings.menu.find((m) => m.id === 'research')?.visible).toBe(false);
    expect(site.of('warning', 'settings.yml')[0].text).toContain('its menu section "Research" is not shown');
    expect(site.site.featured).toEqual([]);
  });
});

describe('likely mistakes: every setting, deleted or filled with nonsense', () => {
  /** SETTINGS without one setting: its line and, for a group, the indented lines under it. */
  const without = (name: string): string => {
    const lines = SETTINGS.split('\n');
    const start = lines.findIndex((l) => l.startsWith(`${name}:`));
    if (start < 0) throw new Error(`no setting "${name}" in the test settings`);
    let end = start + 1;
    while (end < lines.length && /^\s+\S/.test(lines[end])) end++;
    lines.splice(start, end - start);
    return lines.join('\n');
  };

  it('a deleted setting is never a mistake: it falls back and the warning names it', async () => {
    for (const name of SETTING_NAMES) {
      const site = await loadTestSite({ 'settings.yml': without(name) });
      expect(site.of('error'), name).toEqual([]);
      const warnings = site.of('warning', 'settings.yml').filter((m) => m.text.includes(`"${name}"`));
      expect(warnings.length, name).toBeGreaterThan(0);
      expect(warnings[0].text, name).toMatch(/is missing, so/);
      expect(warnings[0].text, name).toMatch(/add a line|copy the group back/);
    }
  });

  it('a setting with a value that cannot be used is never a mistake: it falls back with a warning on its line', async () => {
    const nonsense: Record<string, string> = {
      'featured-count': 'featured-count: many',
      'menu-side': 'menu-side: top',
      'menu-width': 'menu-width: wide',
      'content-width': 'content-width: 9000',
      font: 'font: Comic Sans',
      'text-size': 'text-size: 15px',
      theme: 'theme: night',
      protein: 'protein: haemoglobin',
      heat: 'heat: hot',
      challenge: 'challenge: maybe',
      photo: 'photo: no-such-picture.jpg',
      'site-address': 'site-address: my site',
      'colours-light': 'colours-light: blue',
      'colours-dark': 'colours-dark:\n  background: black',
      menu: 'menu: none',
      links: 'links: github',
      featured: 'featured:\n  - projects/no-such-file.md',
    };
    const fallback = (await loadTestSite()).site.settings;
    for (const [name, line] of Object.entries(nonsense)) {
      const source = without(name).replace('name: Test Person', `name: Test Person\n${line}`);
      const site = await loadTestSite({ 'settings.yml': source });
      expect(site.of('error'), name).toEqual([]);
      const warnings = site.of('warning', 'settings.yml');
      expect(warnings.length, name).toBeGreaterThan(0);
      expect(warnings[0].line, name).toBeGreaterThanOrEqual(2);
      // Everything that was not touched is as before; the touched setting has its built-in value.
      const got = site.site.settings;
      expect(got.layout, name).toEqual(name === 'menu-side' || name === 'menu-width' || name === 'content-width' ? { menuSide: 'left', menuWidth: 300, contentWidth: 330 } : fallback.layout);
      expect(got.font, name).toBe('commit-mono');
      expect(got.textSize, name).toBe(15);
      expect(got.theme, name).toBe('system');
      expect(got.protein, name).toEqual({ default: '1YRF', heat: 15, challenge: true });
      // A photo that is not there is a placeholder, which the menu column leaves out.
      expect(got.photo?.kind ?? 'none', name).toBe(name === 'photo' ? 'placeholder' : 'none');
      expect(got.siteAddress, name).toBe(name === 'site-address' ? null : fallback.siteAddress);
      if (name.startsWith('colours')) expect(got.colours, name).toEqual({ light: DEFAULT_SETTINGS['colours-light'], dark: DEFAULT_SETTINGS['colours-dark'] });
      if (name === 'menu') expect(got.menu.map((m) => m.id), name).toEqual(DEFAULT_SETTINGS.menu.map((m) => m.section));
      if (name === 'links') expect(got.links, name).toEqual([]);
    }
  });
});

async function picture(width = 640, height = 480): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  return sharp({ create: { width, height, channels: 3, background: '#7a8088' } }).png().toBuffer();
}

// Found by five reviewers who used the finished site the way Farrel will.
describe('likely mistakes: found on the finished site', () => {
  it('a DOI typed on its own becomes a doi.org link, not the number of a computer', async () => {
    const site = await loadTestSite({
      'publications/a-paper.md': item(
        'title: A paper\ntype: publication\ndate: 2025\nlinks:\n  DOI: 10.1234/abcd\n  Preprint: doi:10.1101/2025.01.01.123456\n  Journal: doi.org/10.5555/xy-z',
      ),
    });
    expect(site.of('warning', 'publications/a-paper.md')).toEqual([]);
    const links = site.site.items.find((i) => i.slug === 'a-paper')!.links;
    expect(links.map((l) => l.href)).toEqual([
      'https://doi.org/10.1234/abcd',
      'https://doi.org/10.1101/2025.01.01.123456',
      'https://doi.org/10.5555/xy-z',
    ]);
    expect(JSON.stringify(site.site)).not.toContain('10.0.4.210');
  });

  it('a file name on its own under links is not published as a website', async () => {
    const site = await loadTestSite({
      'files/paper.pdf': '%PDF-1.4 test',
      'publications/a-paper.md': item('title: A paper\ntype: publication\ndate: 2025\nlinks:\n  PDF: paper.pdf\n  Slides: slides.pptx\n  Numbers: 192.168.1.1/x'),
    });
    const warnings = site.of('warning', 'publications/a-paper.md');
    expect(warnings.map((m) => m.line)).toEqual([6, 7, 8]);
    expect(warnings[0].text).toContain('the link "PDF" has the address "paper.pdf", which is the name of a file, not an address');
    expect(warnings[0].text).toContain('Did you mean "files/paper.pdf"?');
    expect(warnings[1].text).toContain('upload it to the files folder and write files/slides.pptx here');
    expect(warnings[2].text).toContain('which I can\'t turn into a link');
    expect(site.site.items.find((i) => i.slug === 'a-paper')!.links).toEqual([]);
  });

  it('a DOI or a file name inside a text link gets the same treatment', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT + '\nSee [the paper](10.1234/abcd) and [the PDF](paper.pdf).\n',
    });
    expect(site.site.items[0].html).toContain('href="https://doi.org/10.1234/abcd"');
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.text).toContain('the text links to "paper.pdf", which is not a complete address');
  });

  it('a picture whose name has spaces works inside a text, as it does after image:', async () => {
    const name = 'WhatsApp Image 2025-01-01 at 10.00.00.jpeg';
    const site = await loadTestSite({
      [`images/${name}`]: await picture(),
      'projects/a-project.md': PROJECT.replace('summary:', `image: ${name}\nsummary:`) + `\n![The gel](${name})\n\n![With a title](${name} "A title")\n`,
    });
    expect(site.of('warning')).toEqual([]);
    const html = site.site.items[0].html;
    expect(html).not.toContain('![');
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain('alt="The gel"');
    expect(site.site.items[0].image?.kind).toBe('image');
  });

  it('a misspelt picture name with spaces inside a text: left out, with a warning', async () => {
    const site = await loadTestSite({
      'images/Gel Photo (1).JPG': await picture(),
      'projects/a-project.md': PROJECT + '\n![The gel](Gel Foto 1.JPG)\n',
    });
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(10);
    expect(warning.text).toContain('the text uses the picture "Gel Foto 1.JPG", but I couldn\'t find images/Gel Foto 1.JPG.');
    expect(site.site.items[0].html).not.toContain('![');
  });

  it('a link that Markdown cannot read is reported instead of being published as signs', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT + '\nHere is [my poster](files/my poster.pdf) for you.\n',
    });
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(10);
    expect(warning.text).toContain('I can\'t read the link [my poster](files/my poster.pdf)');
    expect(warning.text).toContain('Rename the file in the files folder so its name has no spaces');
  });

  it('a picture uploaded to the wrong folder: the message says where it is', async () => {
    const site = await loadTestSite({
      'files/gel-photo.jpg': await picture(),
      'team.png': await picture(),
      'projects/a-project.md': PROJECT.replace('summary:', 'image: gel-photo.jpg\nsummary:') + '\n![The team](team.png)\n',
    });
    const texts = site.of('warning', 'projects/a-project.md').map((m) => m.text);
    expect(texts[0]).toContain('I couldn\'t find images/gel-photo.jpg. I found files/gel-photo.jpg, though: pictures have to be in the images folder.');
    expect(texts[1]).toContain('I found team.png outside any folder, though');
    expect(site.site.items[0].image?.kind).toBe('placeholder');
  });

  it('todo in small letters as a whole value is TODO; at the start of a text it gets a warning', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025\nrole: todo\nimage: Todo\nsummary: To do (one sentence)',
        'to do\n\nTo do: write this.\n\nWhat to do next is a real sentence.',
      ),
    });
    const found = site.site.items[0];
    expect(found.role).toBeNull();
    expect(found.image).toBeNull();
    expect(found.html).toBe('<p>To do: write this.</p>\n<p>What to do next is a real sentence.</p>');
    expect(site.of('todo', 'projects/a-project.md').map((m) => m.field)).toEqual(['role', 'image', 'text']);
    const warnings = site.of('warning', 'projects/a-project.md');
    expect(warnings.map((m) => m.line)).toEqual([7, 12]);
    expect(warnings[0].text).toContain('"summary" starts with "To do" and is shown on the site as written.');
    expect(warnings[1].text).toContain('a paragraph starts "To do: write this." and is shown on the site as written.');
    expect(warnings[1].text).toContain('write TODO in capital letters');
  });

  it('a heading without the space after its # signs', async () => {
    const site = await loadTestSite({
      'pages/about.md': '---\ntitle: About\n---\n\n##Bio\n\nSome words.\n\n## Education\n\nMore words. Sample #1 and C# are fine.\n',
    });
    const [warning] = site.of('warning', 'pages/about.md');
    expect(site.of('warning', 'pages/about.md')).toHaveLength(1);
    expect(warning.line).toBe(5);
    expect(warning.text).toBe(
      'the line "##Bio" looks like a heading, but there is no space after the ## signs, so it is shown as plain text with the signs in front. Write it like this: ## Bio',
    );
  });

  it('a template pasted twice into one file: the second block is left off the page', async () => {
    const twice = PROJECT + '\n---\n# A note from the template.\ntitle: A test project\ntype: project\ndate: 2025-10\n---\n\nSecond text.\n';
    const site = await loadTestSite({ 'projects/a-project.md': twice });
    expect(site.of('error')).toEqual([]);
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(10);
    expect(warning.text).toContain('a second block of details');
    expect(warning.text).toContain('move it into a file of its own');
    expect(site.site.items[0].html).toBe('<p>The text of the project.</p>');
  });

  it('a line between two paragraphs (---) is still just a line', async () => {
    const site = await loadTestSite({ 'projects/a-project.md': PROJECT + '\n---\n\nMore text. Note: the date matters.\n\n---\n\nThe end.\n' });
    expect(site.of('warning')).toEqual([]);
    expect(site.site.items[0].html).toContain('<hr>');
    expect(site.site.items[0].html).toContain('The end.');
  });

  it('a menu block that ran into the line above it', async () => {
    const site = await loadTestSite({
      'settings.yml': SETTINGS.replace('    show: yes\n  - section: igem', '    show: yes  - section: igem'),
    });
    const [error] = site.of('error', 'settings.yml');
    expect(error.line).toBe(settingsLine('- section: publications') + 2);
    expect(error.text).toContain('two lines have run together on the line "show: yes  - section: igem"');
    expect(error.text).toContain('a line break is missing before "- section: igem"');
    expect(error.text).toContain('The new line has to start with 2 spaces, then the dash.');
    expect(error.text).not.toContain('double quotes');
  });

  it('a menu block pasted into the links: the message points at the pasted block', async () => {
    const block = '  - section: igem\n    name: iGEM\n    show: yes\n';
    const site = await loadTestSite({ 'settings.yml': SETTINGS.replace(block, '').replace('menu:\n', `${block}menu:\n`) });
    const [error] = site.of('error', 'settings.yml');
    expect(error.line).toBe(settingsLine('menu:'));
    expect(error.text).toContain('the line "- section: igem" starts with a dash, but it sits under "links"');
    expect(error.text).toContain(`Cut lines ${error.line} to ${error.line! + 2} and paste them where the other lines that start with a dash are (under "menu:")`);
  });

  it('a site-address that is not where GitHub publishes the site: a warning on its line, not a quiet sentence', async () => {
    // The example in the settings file is https://yourname.github.io; this site lives one folder further in.
    const published = 'https://example.github.io/my-site-repo';
    const site = await loadTestSite({}, { publishedAddress: published });
    const [warning] = site.of('warning', 'settings.yml');
    expect(site.of('warning')).toHaveLength(1);
    expect(warning.line).toBe(settingsLine('site-address:'));
    expect(warning.text).toContain('"site-address" is https://example.github.io, but GitHub publishes the site at https://example.github.io/my-site-repo');
    expect(warning.text).toContain('change "site-address" to https://example.github.io/my-site-repo, or write TODO there');
    // Right, left as TODO, or built away from GitHub: nothing to say.
    expect((await loadTestSite({}, { publishedAddress: 'https://example.github.io/' })).of('warning')).toEqual([]);
    expect((await loadTestSite({ 'settings.yml': settingsWith('site-address:', 'site-address: TODO') }, { publishedAddress: published })).of('warning')).toEqual([]);
    expect((await loadTestSite()).of('warning')).toEqual([]);
  });

  it('a heat at which the protein does not fold is allowed, with a note that says so', async () => {
    const hot = await loadTestSite({ 'settings.yml': settingsWith('heat:', 'heat: 60') });
    expect(hot.of('warning')).toEqual([]);
    expect(hot.site.settings.protein.heat).toBe(60);
    const [note] = hot.of('note', 'settings.yml').filter((m) => m.text.includes('heat'));
    expect(note.line).toBe(settingsLine('heat:'));
    expect(note.text).toContain('"heat" is 60. Above about 30 the protein folds slowly or only part of the way');
    const mild = await loadTestSite({ 'settings.yml': settingsWith('heat:', 'heat: 30') });
    expect(mild.of('note', 'settings.yml').filter((m) => m.text.includes('heat'))).toEqual([]);
  });
});

describe('likely mistakes: the first line of a group', () => {
  // The slip is on the first line under "links:", "colours-light:" or "menu:".
  // The message has to name that line, not the group's name above it and not
  // the innocent lines below it.

  it('no space after the colon of the first link: names that line, and does not ask for a >', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('Email:', '  Email:person@example.com') });
    const errors = site.of('error');
    expect(errors).toHaveLength(1);
    expect(errors[0].file).toBe('settings.yml');
    expect(errors[0].line).toBe(settingsLine('Email:'));
    expect(errors[0].text).toBe(
      'on the line "Email:person@example.com" there is no space after the colon, so I can\'t tell the name from the value. Write it like this: Email: person@example.com',
    );
    expect(errors[0].text).not.toContain('>');
  });

  it('no space after the colon of the first colour, of a link with a two-word name, and of the first label', async () => {
    const colour = await loadTestSite({ 'settings.yml': settingsWith('background:', '  background:"#ffffff"') });
    expect(colour.of('error')).toHaveLength(1);
    expect(colour.of('error')[0].line).toBe(settingsLine('background:'));
    expect(colour.of('error')[0].text).toContain('there is no space after the colon');
    expect(colour.of('error')[0].text).toContain('Write it like this: background: "#ffffff"');

    const twoWords = await loadTestSite({ 'settings.yml': settingsWith('Email:', '  Google Scholar:https://scholar.google.com/citations?user=x') });
    expect(twoWords.of('error')).toHaveLength(1);
    expect(twoWords.of('error')[0].line).toBe(settingsLine('Email:'));
    expect(twoWords.of('error')[0].text).toContain('Write it like this: Google Scholar: https://scholar.google.com/citations?user=x');

    const wording = wordingYaml().split('\n');
    const typed = wording[1].trim();
    wording[1] = `  ${typed.replace(': ', ':')}`;
    const label = await loadTestSite({ 'wording.yml': wording.join('\n') });
    expect(label.of('error')).toHaveLength(1);
    expect(label.of('error')[0].file).toBe('wording.yml');
    expect(label.of('error')[0].line).toBe(2);
    expect(label.of('error')[0].text).toContain('there is no space after the colon');
    expect(label.of('error')[0].text).toContain(`Write it like this: ${typed}`);
  });

  it('a bio that lost its > is still told to add it, also when its first words have a colon in them', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio:\n  Note:I study medicine in Yogyakarta. My research: genomics\n  and structural biology.'),
    });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('bio:'));
    expect(error.text).toContain('the first line needs a > after the colon');
  });

  it('"links: >" is never a quiet way to lose every link', async () => {
    const source = SETTINGS.replace('links:\n', 'links: >\n').replace('GitHub: https://github.com/example', 'GitHub: TODO');
    const site = await loadTestSite({ 'settings.yml': source });
    expect(site.of('error')).toEqual([]);
    const warnings = site.of('warning', 'settings.yml');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].line).toBe(settingsLine('links:'));
    expect(warnings[0].text).toContain('has a > (or a |) after its colon, which turns every line under it into one piece of text, so no links are shown');
    expect(warnings[0].text).toContain('Delete that sign, so that the line reads  links:  and nothing else');
    expect(site.site.settings.links).toEqual([]);
    // It is not counted as a placeholder.
    expect(site.of('todo', 'settings.yml').filter((m) => m.text.includes('links'))).toEqual([]);

    const inItem = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'links: >\n  Code: TODO\n  Paper: https://example.org/paper\nsummary:'),
    });
    const [warning] = inItem.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(5);
    expect(warning.text).toContain('has a > (or a |) after its colon');
    expect(inItem.site.items[0].links).toEqual([]);
  });

  it('"links: TODO" is still a placeholder, without a warning', async () => {
    const source = SETTINGS.replace(/links:\n(  .*\n)+/, 'links: TODO\n');
    const site = await loadTestSite({ 'settings.yml': source });
    expect(site.of('warning', 'settings.yml')).toEqual([]);
    expect(site.of('todo', 'settings.yml').some((m) => m.text.includes('"links" still says TODO'))).toBe(true);
  });

  it('colours and the menu written as a text fall back, each with a warning on its line', async () => {
    const colours = await loadTestSite({ 'settings.yml': SETTINGS.replace('colours-light:\n', 'colours-light: >\n') });
    expect(colours.of('error')).toEqual([]);
    const [warning] = colours.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('colours-light:'));
    expect(warning.text).toContain('"colours-light" should be followed by five indented lines');
    expect(colours.site.settings.colours.light).toEqual(DEFAULT_SETTINGS['colours-light']);

    const menu = await loadTestSite({ 'settings.yml': SETTINGS.replace('menu:\n', 'menu: >\n') });
    expect(menu.of('error')).toEqual([]);
    const [menuWarning] = menu.of('warning', 'settings.yml');
    expect(menuWarning.line).toBe(settingsLine('menu:'));
    expect(menuWarning.text).toContain('"menu" should be followed by one block per section');
  });

  it('one space too few on the first link: names that line, once, with the number of spaces it needs', async () => {
    const source = SETTINGS.replace('  GitHub: https://github.com/example\n', '  GitHub: https://github.com/example\n  ORCID: TODO\n');
    const lines = source.split('\n');
    const at = settingsLine('Email:', source);
    lines[at - 1] = ' Email: person@example.com';
    const site = await loadTestSite({ 'settings.yml': lines.join('\n') });
    const errors = site.of('error');
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(at);
    expect(errors[0].text).toBe(
      `the line "Email: person@example.com" starts with 1 space, but the other lines under "links" (lines ${at + 1} to ${at + 2}) start with 2 spaces. ` +
        'Make this line start with exactly 2 spaces too (space bar, not Tab), so that they line up. The other lines are fine as they are.',
    );
    // Doing what it says is the whole fix.
    lines[at - 1] = '  Email: person@example.com';
    const fixed = await loadTestSite({ 'settings.yml': lines.join('\n') });
    expect(fixed.of('error')).toEqual([]);
  });

  it('one space too few, or one too many, on the first colour and on the first menu block', async () => {
    const colour = await loadTestSite({ 'settings.yml': settingsWith('background:', ' background: "#ffffff"') });
    expect(colour.of('error')).toHaveLength(1);
    expect(colour.of('error')[0].line).toBe(settingsLine('background:'));
    expect(colour.of('error')[0].text).toContain('starts with 1 space, but the other lines under "colours-light"');
    expect(colour.of('error')[0].text).toContain('Make this line start with exactly 2 spaces too');

    for (const lead of [' ', '   ']) {
      const menu = await loadTestSite({ 'settings.yml': settingsWith('- section: home', `${lead}- section: home`) });
      expect(menu.of('error')).toHaveLength(1);
      expect(menu.of('error')[0].line).toBe(settingsLine('- section: home'));
      expect(menu.of('error')[0].text).toContain(`the line "- section: home" starts with ${lead.length === 1 ? '1 space' : '3 spaces'}, but the other lines of the list under "menu" that start with a dash start with 2 spaces`);
      expect(menu.of('error')[0].text).toContain('Make this line start with exactly 2 spaces too');
    }

    const tooFar = await loadTestSite({ 'settings.yml': settingsWith('Email:', '   Email: person@example.com') });
    // With one other line to compare with, the one that follows the usual two spaces is taken as right.
    expect(tooFar.of('error')).toHaveLength(1);
    expect(tooFar.of('error')[0].line).toBe(settingsLine('Email:'));
    expect(tooFar.of('error')[0].text).toContain('starts with 3 spaces, but the line under it ("GitHub: https://github.com/example") starts with 2 spaces');
  });

  it('a later line of a group that is out of step is told how many spaces the others have', async () => {
    const site = await loadTestSite({ 'settings.yml': settingsWith('text:', ' text: "#16181d"') });
    const [error] = site.of('error');
    expect(error.line).toBe(settingsLine('text:'));
    expect(error.text).toContain('starts with 1 space, but the other lines like it under "colours-light" start with 2 spaces');
    expect(error.text).toContain('Make this line start with exactly 2 spaces too');
  });
});
