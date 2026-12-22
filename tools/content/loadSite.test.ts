// What the loader does with correct content: TODO hiding, menu sections,
// featured cards, pictures, the CV and the text itself.

import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { BUNDLED_MODELS } from '../../src/simulation/data';
import { SECTION_IDS } from '../../src/content/types';
import { DEFAULT_SETTINGS, PROTEIN_NAMES } from './defaults';
import { PROJECT, SETTINGS, loadTestSite, settingsLine, settingsWith } from './testSite';
import { contrast } from './values';
import { readYaml } from './yamlRead';

const item = (details: string, text = 'Some text.') => `---\n${details}\n---\n\n${text}\n`;

async function picture(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 40, g: 120, b: 110 } } })
    .jpeg()
    .toBuffer();
}

describe('a correct site', () => {
  it('loads without any mistake or warning', async () => {
    const site = await loadTestSite();
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    expect(site.site.settings.name).toBe('Test Person');
    expect(site.site.settings.siteAddress).toBe('https://example.github.io');
    expect(site.site.settings.links).toEqual([
      { name: 'Email', address: 'person@example.com', href: 'mailto:person@example.com', kind: 'email' },
      { name: 'GitHub', address: 'https://github.com/example', href: 'https://github.com/example', kind: 'web' },
    ]);
    expect(site.site.items).toHaveLength(1);
    const [project] = site.site.items;
    expect(project).toMatchObject({
      slug: 'a-project',
      file: 'projects/a-project.md',
      section: 'research',
      type: 'project',
      title: 'A project',
      summary: 'One sentence.',
      path: '/research/a-project',
      html: '<p>The text of the project.</p>',
      image: null,
    });
    expect(project.date).toEqual({
      raw: '2025-10-25',
      year: 2025,
      month: 10,
      day: 25,
      sortKey: 20251025,
      display: '25 October 2025',
    });
    expect(site.site.settings.menu.map((m) => m.id)).toEqual([...SECTION_IDS]);
  });

  it('keeps every value as text until the loader decides what it means', () => {
    const parsed = readYaml('a: yes\nb: 2025\nc: 2025-10-25\nd: null\ne: 1e3\n');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.root?.kind !== 'map') throw new Error('expected a map');
    expect(parsed.root.entries.map((e) => (e.value.kind === 'text' ? e.value.value : null))).toEqual([
      'yes',
      '2025',
      '2025-10-25',
      'null',
      '1e3',
    ]);
    expect(parsed.root.entries.map((e) => e.line)).toEqual([1, 2, 3, 4, 5]);
  });

  it('puts items in the section their type says, whatever the folder', async () => {
    const site = await loadTestSite({
      'projects/a-paper.md': item('title: A paper\ntype: publication\ndate: 2024\nauthors: A B, C D\nvenue: Journal'),
      'projects/a-team.md': item('title: A team\ntype: igem\ndate: 2023'),
      'talks-and-awards/a-talk.md': item('title: A talk\ntype: talk\ndate: 2022'),
      'talks-and-awards/an-award.md': item('title: An award\ntype: award\ndate: 2021'),
    });
    expect(site.of('error')).toEqual([]);
    const sectionOf = (slug: string) => site.site.items.find((i) => i.slug === slug)!.section;
    expect(sectionOf('a-paper')).toBe('publications');
    expect(sectionOf('a-team')).toBe('igem');
    expect(sectionOf('a-talk')).toBe('talks-and-awards');
    expect(sectionOf('an-award')).toBe('talks-and-awards');
    expect(site.site.counts).toMatchObject({
      home: 5,
      research: 1,
      publications: 1,
      igem: 1,
      'talks-and-awards': 2,
    });
    // Newest first.
    expect(site.site.items.map((i) => i.date.year)).toEqual([2025, 2024, 2023, 2022, 2021]);
    expect(site.site.items.find((i) => i.slug === 'a-paper')).toMatchObject({
      authors: 'A B, C D',
      venue: 'Journal',
    });
  });

  it('ignores _templates and START-HERE.md', async () => {
    const site = await loadTestSite({
      '_templates/project.md': item('title: Name of the project\ntype: project\ndate: 2025-10-25'),
      'START-HERE.md': '# How to edit\n\nTODO nothing.\n',
    });
    expect(site.site.items.map((i) => i.slug)).toEqual(['a-project']);
    expect(site.messages.some((m) => m.file.includes('_templates') || m.file.includes('START'))).toBe(false);
  });
});

describe('a missing content folder', () => {
  it('is reported as one plain mistake', async () => {
    const { loadSite } = await import('./loadSite');
    const result = await loadSite('/no/such/folder/my-site');
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].level).toBe('error');
    expect(result.messages[0].text).toContain('I couldn\'t find the content folder');
    expect(result.site.settings.name).toBe(DEFAULT_SETTINGS.name);
  });
});

describe('TODO', () => {
  it('drops a detail that says TODO and lists it', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025\nsummary: Real summary.\nrole: TODO (your role)\nimage: TODO\nlinks:\n  Code: TODO\n  Paper: https://doi.org/10.1/x',
      ),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    const [project] = site.site.items;
    expect(project.summary).toBe('Real summary.');
    expect(project.role).toBeNull();
    expect(project.image).toBeNull();
    expect(project.links.map((l) => l.name)).toEqual(['Paper']);
    const todos = site.of('todo', 'projects/a-project.md');
    expect(todos.map((t) => [t.field, t.line])).toEqual([
      ['role', 6],
      ['image', 7],
      ['links: Code', 9],
    ]);
    expect(todos[0].text).toBe('"role" still says TODO, so it is left off the page.');
  });

  it('drops a paragraph or list item that says TODO and lists it', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025',
        'First paragraph.\n\nTODO: describe the method.\n\n- done\n- TODO second point\n- also done\n\nLast paragraph.',
      ),
    });
    const [project] = site.site.items;
    expect(project.html).toBe(
      '<p>First paragraph.</p>\n<ul>\n<li>done</li>\n<li>also done</li>\n</ul>\n<p>Last paragraph.</p>',
    );
    expect(project.html).not.toContain('TODO');
    const todos = site.of('todo', 'projects/a-project.md');
    expect(todos.map((t) => t.line)).toEqual([9, 12]);
    expect(todos[0].text).toContain('a paragraph that starts "TODO: describe the method."');
    expect(todos[1].text).toContain('a list item that starts "TODO second point"');
  });

  it('drops a heading whose whole section says TODO', async () => {
    const site = await loadTestSite({
      'pages/about.md': '## Bio\n\nReal words.\n\n## Education\n\nTODO: add degrees.\n\n## Languages\n\nEnglish.\n',
    });
    expect(site.site.pages.about.headings.map((h) => h.text)).toEqual(['Bio', 'Languages']);
    expect(site.site.pages.about.html).not.toContain('Education');
  });

  it('does not treat "todo" inside a word or in small letters as TODO', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: Mastodon and my todo list\ntype: project\ndate: 2025'),
    });
    expect(site.site.items[0].title).toBe('Mastodon and my todo list');
  });

  it('hides a whole item whose title or date says TODO, without calling it a mistake', async () => {
    const site = await loadTestSite({
      'publications/draft.md': item(
        'title: TODO\ntype: publication\ndate: TODO\nauthors: TODO\nlinks:\n  DOI: TODO',
        'TODO: write this.',
      ),
      'projects/no-date-yet.md': item('title: Real title\ntype: project\ndate: TODO'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.site.items.map((i) => i.slug)).toEqual(['a-project']);
    expect(JSON.stringify(site.site)).not.toContain('Real title');
    const [draft] = site.of('todo', 'publications/draft.md');
    expect(site.of('todo', 'publications/draft.md')).toHaveLength(1);
    expect(draft.field).toBe('title and date');
    expect(draft.text).toContain('this item is hidden until "title" and "date" are filled in');
    expect(draft.text).toContain('Also still TODO: authors, links: DOI, the text.');
    expect(site.of('todo', 'projects/no-date-yet.md')[0].text).toContain(
      'this item is hidden until "date" is filled in',
    );
  });

  it('hides settings that say TODO and lists them', async () => {
    const settings = settingsWith('site-address:', 'site-address: TODO').replace(
      'GitHub: https://github.com/example',
      'GitHub: TODO',
    );
    const site = await loadTestSite({ 'settings.yml': settings });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')).toEqual([]);
    expect(site.site.settings.links.map((l) => l.name)).toEqual(['Email']);
    expect(site.site.settings.photo).toBeNull();
    expect(site.site.settings.siteAddress).toBeNull();
    const todos = site.of('todo', 'settings.yml');
    expect(todos.map((t) => t.field)).toEqual(['photo', 'site-address', 'links: GitHub']);
    expect(todos[2].line).toBe(settingsLine('GitHub:'));
    expect(todos[2].text).toBe('the link "GitHub" still says TODO, so it is not shown.');
  });
});

describe('menu sections', () => {
  it('hides a section with nothing to show, and says so', async () => {
    const site = await loadTestSite({
      'publications/draft.md': item('title: TODO\ntype: publication\ndate: TODO'),
    });
    const menu = Object.fromEntries(site.site.settings.menu.map((m) => [m.id, m]));
    expect(menu.research.visible).toBe(true);
    expect(menu.research.count).toBe(1);
    expect(menu.publications.visible).toBe(false);
    expect(menu.igem.visible).toBe(false);
    expect(menu.home.visible).toBe(true);
    expect(menu.about.visible).toBe(true);
    expect(menu.contact.visible).toBe(true);
    const notes = site.of('note', 'settings.yml');
    expect(notes.map((n) => n.line)).toEqual([
      settingsLine('- section: publications'),
      settingsLine('- section: igem'),
      settingsLine('- section: talks-and-awards'),
    ]);
    expect(notes[0].text).toContain('the menu section "Publications" hides itself for now');
  });

  it('hides a section with show: no, keeps the order and the names from settings', async () => {
    const settings = SETTINGS.replace(
      '  - section: research\n    name: Research\n    show: yes\n',
      '',
    ).replace(
      '  - section: home\n    name: Home\n    show: yes\n',
      '  - section: research\n    name: My work\n    show: no\n  - section: home\n    name: Start\n    show: yes\n',
    );
    const site = await loadTestSite({ 'settings.yml': settings });
    expect(site.of('warning')).toEqual([]);
    expect(site.site.settings.menu.slice(0, 2)).toEqual([
      { id: 'research', name: 'My work', visible: false, path: '/research', count: 1 },
      { id: 'home', name: 'Start', visible: true, path: '/', count: 1 },
    ]);
  });

  it('suggests the section that was probably meant', async () => {
    const site = await loadTestSite({
      'settings.yml': SETTINGS.replace('- section: publications', '- section: publication'),
    });
    const [warning] = site.of('warning');
    expect(warning.text).toContain('a section called "publication", which doesn\'t exist');
    expect(warning.text).toContain('Did you mean "publications"?');
  });

  it('makes the headings of the About page children of About', async () => {
    const site = await loadTestSite();
    expect(site.site.pages.about.headings).toEqual([
      { id: 'bio', text: 'Bio' },
      { id: 'education', text: 'Education' },
    ]);
    expect(site.site.pages.about.html).toContain('<h2 id="bio">Bio</h2>');
    expect(site.site.pages.about.title).toBe('About');
    expect(site.site.pages.aboutThisSimulation.html).toContain('One bead per residue.');
  });
});

describe('featured cards', () => {
  const three = {
    'projects/old.md': item('title: Old\ntype: project\ndate: 2020\nfeatured: yes'),
    'projects/new.md': item('title: New\ntype: project\ndate: 2024\nfeatured: yes'),
    'projects/middle.md': item('title: Middle\ntype: project\ndate: 2022\nfeatured: yes'),
    'projects/plain.md': item('title: Plain\ntype: project\ndate: 2026\nfeatured: no'),
  };

  it('uses the order written in settings.yml', async () => {
    const site = await loadTestSite({
      ...three,
      'settings.yml': settingsWith('featured: []', 'featured:\n  - projects/old.md\n  - projects/plain.md'),
    });
    expect(site.of('warning')).toEqual([]);
    expect(site.site.featured).toEqual(['old', 'plain']);
  });

  it('uses "featured: yes" from the files, newest first, when the list is empty', async () => {
    const site = await loadTestSite({
      ...three,
      'settings.yml': settingsWith('featured-count:', 'featured-count: 4'),
    });
    expect(site.site.featured).toEqual(['new', 'middle', 'old']);
  });

  it('shows no more cards than featured-count', async () => {
    const site = await loadTestSite(three);
    expect(site.site.featured).toEqual(['new', 'middle']);
  });

  it('warns about entries that do not exist or are still hidden', async () => {
    const site = await loadTestSite({
      ...three,
      'projects/draft.md': item('title: TODO\ntype: project\ndate: TODO'),
      'settings.yml': settingsWith(
        'featured: []',
        'featured:\n  - projects/nwe.md\n  - projects/draft.md\n  - projects/new.md',
      ),
    });
    const warnings = site.of('warning', 'settings.yml');
    const line = settingsLine('featured: []');
    expect(warnings.map((w) => w.line)).toEqual([line + 1, line + 2]);
    expect(warnings[0].text).toContain('"featured" lists "projects/nwe.md", but there is no such file');
    expect(warnings[0].text).toContain('Did you mean "projects/new.md"?');
    expect(warnings[1].text).toContain('projects/draft.md, but that item is still hidden');
    expect(site.site.featured).toEqual(['new']);
  });
});

describe('pictures and files', () => {
  it('resizes a picture to three widths and records its size', async () => {
    const site = await loadTestSite({
      'images/team.jpg': await picture(2000, 1000),
      'projects/a-project.md': PROJECT.replace('summary:', 'image: team.jpg\nsummary:'),
    });
    expect(site.of('warning')).toEqual([]);
    const image = site.site.items[0].image;
    if (image?.kind !== 'image') throw new Error('expected a picture');
    expect(image.variants.map((v) => [v.width, v.height])).toEqual([
      [112, 56],
      [640, 320],
      [1280, 640],
    ]);
    expect(image.width).toBe(1280);
    expect(image.height).toBe(640);
    expect(image.alt).toBe('A project');
    for (const variant of image.variants) {
      expect(variant.url).toMatch(/^\/img\/[0-9a-f]{12}-\d+\.webp$/);
      const asset = site.assets.find((a) => `/${a.to}` === variant.url);
      expect(asset && existsSync(asset.from)).toBe(true);
    }
  });

  it('never makes a small picture larger', async () => {
    const site = await loadTestSite({
      'images/small.png': await picture(300, 200),
      'settings.yml': settingsWith('photo:', 'photo: small.png'),
    });
    const photo = site.site.settings.photo;
    if (photo?.kind !== 'image') throw new Error('expected a picture');
    expect(photo.variants.map((v) => v.width)).toEqual([112, 300]);
    expect(photo.width).toBe(300);
    expect(photo.alt).toBe('Test Person');
  });

  it('shows a placeholder for a file that is not really a picture', async () => {
    const site = await loadTestSite({
      'images/broken.jpg': 'this is not a picture',
      'projects/a-project.md': PROJECT.replace('summary:', 'image: broken.jpg\nsummary:'),
    });
    expect(site.of('error')).toEqual([]);
    expect(site.of('warning')[0].text).toContain('images/broken.jpg isn\'t a picture I can open');
    expect(site.site.items[0].image?.kind).toBe('placeholder');
  });

  it('finds the CV, preferring the PDF', async () => {
    const site = await loadTestSite({ 'files/cv.docx': 'x' });
    expect(site.site.cv).toEqual({ url: '/files/cv.pdf', fileName: 'cv.pdf' });
    expect(site.assets.map((a) => a.to)).toContain('files/cv.pdf');
  });

  it('lists a missing CV under things to do', async () => {
    const site = await loadTestSite({ 'files/cv.pdf': null });
    expect(site.site.cv).toBeNull();
    expect(site.of('todo', 'files/')[0].text).toContain('Upload a file called cv.pdf');
  });

  it('uses the base path of the site in addresses', async () => {
    const { loadSite } = await import('./loadSite');
    const first = await loadTestSite();
    const again = await loadSite(first.dir, { base: '/portfolio/', cacheDir: `${first.dir}/.image-cache` });
    expect(again.site.cv?.url).toBe('/portfolio/files/cv.pdf');
  });
});

describe('the text of an item', () => {
  it('opens outside links in a new tab and never runs typed HTML', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025',
        'See [the paper](https://doi.org/10.1/x) and [my CV](files/cv.pdf).\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))',
      ),
    });
    const html = site.site.items[0].html;
    expect(html).toContain('<a href="https://doi.org/10.1/x" target="_blank" rel="noopener">the paper</a>');
    expect(html).toContain('<a href="/files/cv.pdf">my CV</a>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('href="javascript:');
  });

  it('warns about a link to a file that is not in the files folder', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', '[Poster](files/postr.pdf)'),
      'files/poster.pdf': 'x',
    });
    const [warning] = site.of('warning');
    expect(warning.line).toBe(7);
    expect(warning.text).toContain('the text links to files/postr.pdf');
    expect(warning.text).toContain('Did you mean "files/poster.pdf"?');
  });
});

describe('the built-in settings', () => {
  it('name proteins that are bundled with the site', () => {
    const bundled = BUNDLED_MODELS.map((m) => m.id as string);
    for (const id of Object.values(PROTEIN_NAMES)) expect(bundled).toContain(id);
    expect(Object.keys(PROTEIN_NAMES)).toContain(DEFAULT_SETTINGS.protein);
  });

  it('use colours that are readable (WCAG AA)', () => {
    for (const palette of [DEFAULT_SETTINGS['colours-light'], DEFAULT_SETTINGS['colours-dark']]) {
      for (const key of ['text', 'muted', 'accent'] as const) {
        expect(contrast(palette[key], palette.background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
