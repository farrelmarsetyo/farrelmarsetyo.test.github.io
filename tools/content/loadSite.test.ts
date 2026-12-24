// What the loader does with correct content: TODO hiding, menu sections,
// featured cards, pictures, the CV and the text itself.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { BUNDLED_MODELS } from '../../src/simulation/data/index.ts';
import { SECTION_IDS } from '../../src/content/types.ts';
import { DEFAULT_SETTINGS, DEFAULT_WORDING, PROTEIN_NAMES } from './defaults.ts';
import { leafRowId, sectionRowId } from '../../src/parts/NavTree/treeModel.ts';
import { RESERVED_IDS } from './markdown.ts';
import { loadSite } from './loadSite.ts';
import { PROJECT, SETTINGS, loadTestSite, settingsLine, settingsWith } from './testSite.ts';
import { contrast } from './values.ts';
import { readYaml } from './yamlRead.ts';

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

  // The real files of my-site/_templates, as Farrel will copy them.
  const TEMPLATE_FOLDER = resolve(import.meta.dirname, '../../my-site/_templates');
  const TEMPLATES = [
    { file: 'project.md', folder: 'projects', section: 'research' },
    { file: 'igem.md', folder: 'projects', section: 'igem' },
    { file: 'publication.md', folder: 'publications', section: 'publications' },
    { file: 'talk.md', folder: 'talks-and-awards', section: 'talks-and-awards' },
    { file: 'award.md', folder: 'talks-and-awards', section: 'talks-and-awards' },
    { file: 'blog-post.md', folder: 'blog', section: 'blog' },
  ] as const;

  it('has a template for every type, and no other files in _templates', () => {
    expect(readdirSync(TEMPLATE_FOLDER).sort()).toEqual(TEMPLATES.map((t) => t.file).sort());
  });

  it('a template copied and left exactly as it is publishes nothing: no made-up role, links or protein', async () => {
    for (const template of TEMPLATES) {
      const source = readFileSync(join(TEMPLATE_FOLDER, template.file), 'utf8');
      const site = await loadTestSite({ [`${template.folder}/copy.md`]: source });
      expect(site.site.items.map((i) => i.slug), template.file).toEqual(['a-project']);
      const mine = site.messages.filter((m) => m.file === `${template.folder}/copy.md`);
      expect(mine.filter((m) => m.level === 'error' || m.level === 'warning'), template.file).toEqual([]);
      expect(mine.some((m) => m.level === 'todo'), template.file).toBe(true);
    }
  });

  it('a template with only title and date filled in is a published item of the right section, with nothing invented', async () => {
    for (const template of TEMPLATES) {
      const source = readFileSync(join(TEMPLATE_FOLDER, template.file), 'utf8')
        .replace('title: TODO', 'title: My real title')
        .replace('date: TODO', 'date: 2026-03');
      const site = await loadTestSite({ [`${template.folder}/copy.md`]: source });
      const mine = site.messages.filter((m) => m.file === `${template.folder}/copy.md`);
      expect(mine.filter((m) => m.level === 'error' || m.level === 'warning'), template.file).toEqual([]);
      const copy = site.site.items.find((i) => i.slug === 'copy');
      expect(copy, template.file).toMatchObject({ title: 'My real title', section: template.section, links: [], pdbId: null, featured: false });
      expect(copy?.role ?? '', template.file).toBe('');
      expect(copy?.summary ?? '', template.file).toBe('');
      expect(copy?.html, template.file).not.toContain('TODO');
    }
  });

  it('ignores _templates and START-HERE.md', async () => {
    const site = await loadTestSite({
      '_templates/project.md': item('title: TODO\ntype: project\ndate: 2025-10-25'),
      'START-HERE.md': '# How to edit\n\nTODO nothing.\n',
    });
    expect(site.site.items.map((i) => i.slug)).toEqual(['a-project']);
    expect(site.messages.some((m) => m.file.includes('_templates') || m.file.includes('START'))).toBe(false);
  });
});

describe('a missing content folder', () => {
  it('is reported as one plain mistake', async () => {
    const { loadSite } = await import('./loadSite.ts');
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
      settingsLine('- section: blog'),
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
    // The one listed item that exists comes first; the place left over goes to the newest "featured: yes" item.
    expect(site.site.featured).toEqual(['new', 'middle']);
  });

  it('adds the items that say "featured: yes" after the ones listed in settings.yml', async () => {
    const site = await loadTestSite({
      ...three,
      'settings.yml': settingsWith('featured: []', 'featured:\n  - projects/plain.md').replace('featured-count: 2', 'featured-count: 4'),
    });
    expect(site.of('warning')).toEqual([]);
    // Nothing to say about the cards (the only notes are about the menu sections that are still empty).
    expect(site.of('note').filter((n) => n.text.includes('featured'))).toEqual([]);
    expect(site.site.featured).toEqual(['plain', 'new', 'middle', 'old']);
  });

  it('says so in the item\'s own file when "featured: yes" finds no place', async () => {
    const site = await loadTestSite({
      ...three,
      'settings.yml': settingsWith('featured: []', 'featured:\n  - projects/plain.md'),
    });
    expect(site.site.featured).toEqual(['plain', 'new']);
    const [note] = site.of('note', 'projects/middle.md');
    expect(note.line).toBe(5);
    expect(note.text).toContain('this item says "featured: yes", but the 2 places for big cards are already taken');
    expect(note.text).toContain('raise "featured-count" in settings.yml or put it in that list');
    expect(site.of('note', 'projects/old.md')).toHaveLength(1);
    expect(site.of('note', 'projects/new.md')).toEqual([]);
  });

  it('does not give a place to an item whose menu section is hidden', async () => {
    const site = await loadTestSite({
      ...three,
      'publications/paper.md': item('title: Paper\ntype: publication\ndate: 2025\nfeatured: yes'),
      'publications/second.md': item('title: Second\ntype: publication\ndate: 2023\nfeatured: yes'),
      'settings.yml': settingsWith('featured: []', 'featured:\n  - publications/paper.md\n  - projects/old.md').replace(
        'name: Publications\n    show: yes',
        'name: Publications\n    show: no',
      ),
    });
    const [warning] = site.of('warning', 'settings.yml');
    expect(warning.line).toBe(settingsLine('featured: []') + 1);
    expect(warning.text).toContain('"featured" lists publications/paper.md, but its menu section "Publications" is not shown');
    expect(warning.text).toContain('show: yes');
    // Both places are filled by items that have a page.
    expect(site.site.featured).toEqual(['old', 'new']);
    const [note] = site.of('note', 'publications/second.md');
    expect(note.line).toBe(5);
    expect(note.text).toContain('its menu section "Publications" is not shown');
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
    const { loadSite } = await import('./loadSite.ts');
    const first = await loadTestSite();
    const again = await loadSite(first.dir, { base: '/portfolio/', cacheDir: `${first.dir}/.image-cache` });
    expect(again.site.cv?.url).toBe('/portfolio/files/cv.pdf');
  });

  it('puts the base path in front of links to other pages of the site', async () => {
    const { loadSite } = await import('./loadSite.ts');
    const first = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio: Read [about me](/about/) or [my code](https://github.com/example).'),
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', 'See [the about page](/about/#bio), [a paper](https://doi.org/10.1/x) and [another](//example.org/x).'),
    });
    // Served from the top of a domain, the links stay as typed.
    expect(first.site.items[0].html).toContain('<a href="/about/#bio">the about page</a>');
    expect(first.site.settings.bioHtml).toContain('<a href="/about/">about me</a>');
    const again = await loadSite(first.dir, { base: '/portfolio/', cacheDir: `${first.dir}/.image-cache` });
    expect(again.site.items[0].html).toContain('<a href="/portfolio/about/#bio">the about page</a>');
    expect(again.site.settings.bioHtml).toContain('<a href="/portfolio/about/">about me</a>');
    // Other websites are left alone.
    expect(again.site.items[0].html).toContain('href="https://doi.org/10.1/x"');
    expect(again.site.items[0].html).toContain('href="//example.org/x"');
    expect(again.site.settings.bioHtml).toContain('href="https://github.com/example"');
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
    // A new tab, nothing told to the other site, the same small sign as the site's other outside links, and the words for screen readers.
    expect(html).toContain(
      '<a href="https://doi.org/10.1/x" target="_blank" rel="noopener noreferrer">the paper<span class="ui-glyph text-link-sign" aria-hidden="true">-&gt;</span><span class="visually-hidden"> (opens in a new tab)</span></a>',
    );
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

describe('headings and links inside the site', () => {
  it('never gives a heading an id the page itself uses', async () => {
    const site = await loadTestSite({
      'pages/about.md': '---\ntitle: About\n---\n\n## Content\n\nWords.\n\n## Root\n\nWords.\n\n## Site menu\n\nWords.\n\n## Content\n\nMore.\n',
    });
    expect(site.site.pages.about.headings.map((h) => h.id)).toEqual(['content-2', 'root-2', 'site-menu-2', 'content-3']);
    expect(site.site.pages.about.html).not.toContain('id="content"');
    for (const id of RESERVED_IDS) expect(site.site.pages.about.html).not.toContain(`id="${id}"`);
  });

  it('reserves every id that is written out in the parts of the page', () => {
    // An id typed as plain text in src/parts or index.html: id="content", SHEET_ID = 'site-sheet', ...
    const found = new Set<string>(['root']);
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) {
          const source = readFileSync(path, 'utf8');
          for (const m of source.matchAll(/\bid="([^"]+)"/g)) found.add(m[1]);
          for (const m of source.matchAll(/\b[A-Z_]+_ID = '([^']+)'/g)) found.add(m[1]);
        }
      }
    };
    walk(resolve(__dirname, '../../src/parts'));
    expect([...found].sort()).toEqual([...RESERVED_IDS].sort());
  });

  it('gives the headings of an item an id too', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', '## Results\n\nWords.\n\n## Results\n\nMore.'),
    });
    expect(site.site.items[0].html).toContain('<h2 id="results">Results</h2>');
    expect(site.site.items[0].html).toContain('<h2 id="results-2">Results</h2>');
  });

  it('accepts links to pages, items and headings that exist', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio: Read [about me](/about/) or see [the start](/).'),
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025',
        '[About](/about/#education), [itself](/research/a-project), [the list](/research/), [contact](/contact/index.html), [a structure](/view/1UBQ/), [also](/research/?view=1UBQ).',
      ),
    });
    expect(site.of('warning')).toEqual([]);
  });

  it('warns about a link to a page that does not exist, and suggests the one meant', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', 'First line.\n\nSee [the team](/reserch/a-project/).'),
      'pages/contact.md': '---\ntitle: Contact\n---\n\nSee [me](/abuot/).\n',
    });
    const [warning] = site.of('warning', 'projects/a-project.md');
    expect(warning.line).toBe(9);
    expect(warning.text).toContain('the text links to /reserch/a-project/, but there is no such page on this site');
    expect(warning.text).toContain('Did you mean "/research/a-project/"?');
    expect(site.of('warning', 'pages/contact.md')[0].text).toContain('Did you mean "/about/"?');
    // A link the build knows is dead is not published: the words stay, the link goes.
    expect(warning.text).toContain('The words are shown without a link for now.');
    expect(site.site.items[0].html).toBe('<p>First line.</p>\n<p>See the team.</p>');
    expect(site.site.pages.contact.html).toBe('<p>See me.</p>');
  });

  it('publishes no link that leads to "page not found", and leaves no trace of the check in the page', async () => {
    const site = await loadTestSite(
      {
        'settings.yml': settingsWith('bio:', 'bio: See [my talks](/talks-and-awards/), [me](/about/) and [this](a-project).'),
        'projects/a-project.md': item(
          'title: A project\ntype: project\ndate: 2025',
          'A [poster](files/poster.pdf), my [CV](files/cv.pdf), a [page](/about/), a [slip](/abuot/), a [name](about), [nothing](nowhere), the [viewer](/view/1UBQ/) and [outside](https://example.org "A title").',
        ),
      },
    );
    const html = site.site.items[0].html;
    // Dead: a file that is not there, a page that does not exist, a name that matches nothing.
    expect(html).toContain('A poster, my');
    expect(html).toContain('a slip, a');
    expect(html).toContain(', nothing, the');
    // Alive, or plainly meant: kept, or given the address that was meant.
    expect(html).toContain('<a href="/files/cv.pdf">CV</a>');
    expect(html).toContain('<a href="/about/">page</a>');
    expect(html).toContain('<a href="/about/">name</a>');
    expect(html).toContain('<a href="/view/1UBQ/">viewer</a>');
    expect(html).toContain('<a href="https://example.org" title="A title" target="_blank" rel="noopener noreferrer">outside<span');
    expect(site.site.settings.bioHtml).toBe('See my talks, <a href="/about/">me</a> and <a href="/research/a-project/">this</a>.');
    expect(site.of('warning', 'projects/a-project.md')).toHaveLength(4);
    expect(site.of('warning', 'settings.yml')).toHaveLength(2);
    expect(JSON.stringify(site.site)).not.toContain('data-link-check');
  });

  it('uses the base path of the site in a link it completes', async () => {
    const site = await loadSite(
      (await loadTestSite({ 'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', 'My [CV](cv.pdf) and [me](about).') })).dir,
      { base: '/some-repo/' },
    );
    expect(site.site.items[0].html).toBe('<p>My <a href="/some-repo/files/cv.pdf">CV</a> and <a href="/some-repo/about/">me</a>.</p>');
  });

  it('warns about a link in the bio, a link to a hidden section and a heading that is not there', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio: See [my talks](/talks-and-awards/).'),
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', 'See [my schools](/about/#educaton).'),
    });
    const [inSettings] = site.of('warning', 'settings.yml');
    expect(inSettings.line).toBe(settingsLine('bio:'));
    expect(inSettings.text).toContain('the text links to /talks-and-awards/, but there is no such page');
    const [inItem] = site.of('warning', 'projects/a-project.md');
    expect(inItem.text).toContain('the About page has no heading that gives "#educaton"');
    expect(inItem.text).toContain('Did you mean "#education"?');
  });
});

describe('links in a text that are not a complete address', () => {
  it('completes a web address typed without https://, and marks it as leaving the site', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio: I study at [UGM](ugm.ac.id).'),
      'projects/a-project.md': item(
        'title: A project\ntype: project\ndate: 2025',
        'See [the team](www.example.org/team?year=2025#wet-lab), [the lab](example.org) and [mail](mailto:a@example.org).',
      ),
    });
    expect(site.of('warning')).toEqual([]);
    const html = site.site.items[0].html;
    expect(html).toContain('<a href="https://www.example.org/team?year=2025#wet-lab" target="_blank" rel="noopener noreferrer">the team<span class="ui-glyph text-link-sign"');
    expect(html).toContain('href="https://example.org"');
    expect(html).toContain('<a href="mailto:a@example.org">mail</a>');
    expect(site.site.settings.bioHtml).toContain('<a href="https://ugm.ac.id" target="_blank"');
  });

  it('warns about an address that is neither complete nor starts with /, and suggests the page or file meant', async () => {
    const site = await loadTestSite({
      'settings.yml': settingsWith('bio:', 'bio: See [my project](a-project).'),
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', 'First line.\n\nMore in [About](../about/), [the file](a-project.md), [my CV](cv.pdf) and [nothing](somewhere-else).'),
    });
    const inItem = site.of('warning', 'projects/a-project.md');
    expect(inItem).toHaveLength(4);
    for (const warning of inItem) {
      expect(warning.line).toBe(9);
      expect(warning.text).toContain('which is not a complete address');
    }
    // One page, or one file, has exactly that name: it is used, and the warning says what to write.
    expect(inItem[0].text).toBe(
      'the text links to "../about/", which is not a complete address. I\'m using "/about/" for it, because that is the only page with that name. To make this message go away, write /about/ in the link yourself.',
    );
    expect(inItem[1].text).toContain('the text links to "a-project.md"');
    expect(inItem[1].text).toContain('I\'m using "/research/a-project/" for it');
    // A file name is not taken for a website.
    expect(inItem[2].text).toContain('the text links to "cv.pdf"');
    expect(inItem[2].text).toContain('I\'m using "files/cv.pdf" for it, because that is the only file with that name');
    // Nothing has that name: the words are shown without a link, and the warning says how to write one.
    expect(inItem[3].text).toContain('the text links to "somewhere-else", which is not a complete address, so the link would lead to "page not found". The words are shown without a link for now.');
    expect(inItem[3].text).not.toContain('Did you mean');
    expect(inItem[3].text).toContain('starting with / (like /igem/igem-2025/)');
    expect(inItem[3].text).toContain('starting with https://');
    expect(site.site.items[0].html).toBe(
      '<p>First line.</p>\n<p>More in <a href="/about/">About</a>, <a href="/research/a-project/">the file</a>, <a href="/files/cv.pdf">my CV</a> and nothing.</p>',
    );
    const [inBio] = site.of('warning', 'settings.yml');
    expect(inBio.line).toBe(settingsLine('bio:'));
    expect(inBio.text).toContain('I\'m using "/research/a-project/" for it');
    expect(site.site.settings.bioHtml).toBe('See <a href="/research/a-project/">my project</a>.');
  });

  it('only guesses, and publishes no link, when the name is close to a page but not the same', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': item('title: A project\ntype: project\ndate: 2025', 'See [me](abuot) and [the PDF](cv2.pdf).'),
    });
    const [page, file] = site.of('warning', 'projects/a-project.md');
    expect(page.text).toContain('The words are shown without a link for now. Did you mean "/about/"?');
    expect(file.text).toContain('The words are shown without a link for now. Did you mean "files/cv.pdf"?');
    expect(site.site.items[0].html).toBe('<p>See me and the PDF.</p>');
  });

  it('accepts a link to a heading of the same text and warns when there is no such heading', async () => {
    const site = await loadTestSite({
      'pages/about.md': '---\ntitle: About\n---\n\nJump to [my schools](#education) or [my work](#wrok).\n\n## Education\n\nWords.\n\n## Work\n\nWords.\n',
      'settings.yml': settingsWith('bio:', 'bio: Read [more](#education).'),
    });
    const [inPage] = site.of('warning', 'pages/about.md');
    expect(site.of('warning', 'pages/about.md')).toHaveLength(1);
    expect(inPage.line).toBe(5);
    expect(inPage.text).toContain('the text links to "#wrok", but this text has no heading that gives "#wrok"');
    expect(inPage.text).toContain('Did you mean "#work"?');
    expect(inPage.text).toContain('(now: #education, #work)');
    // The bio is one line without headings: "#education" means nothing there.
    expect(site.of('warning', 'settings.yml')[0].text).toContain('the text links to "#education", which is not a complete address');
  });

  it('never gives a heading the id of a row of the menu', async () => {
    const site = await loadTestSite({
      'pages/about.md': '---\ntitle: About\n---\n\n## Menu home\n\nWords.\n\n## Menu -- about\n\nWords.\n\n## Menu research branch\n\nWords.\n',
    });
    const ids = site.site.pages.about.headings.map((h) => h.id);
    expect(ids).toEqual(['menu-home', 'menu-about', 'menu-research-branch']);
    // The menu's rows: always two hyphens in a row, which a heading's id never has.
    for (const id of ids) expect(id).not.toContain('--');
    expect(sectionRowId('home')).toBe('menu--home');
    expect(leafRowId('about', 'menu-home')).toContain('--');
    for (const id of [sectionRowId('home'), sectionRowId('about'), `${sectionRowId('research')}-branch`, leafRowId('about', ids[0])]) {
      expect(ids).not.toContain(id);
      expect(id).toMatch(/--/);
    }
  });
});

describe('files in the wrong place', () => {
  it('says so for a file outside the folders, an unknown folder, a folder in a folder and an extra page', async () => {
    const site = await loadTestSite({
      'my-new-project.md': item('title: New\ntype: project\ndate: 2025'),
      'project/another.md': item('title: Another\ntype: project\ndate: 2025'),
      'projects/2025/third.md': item('title: Third\ntype: project\ndate: 2025'),
      'pages/abuot.md': 'Words.\n',
      'setings.yml': 'name: X\n',
    });
    expect(site.site.items.map((i) => i.slug)).toEqual(['a-project']);
    expect(site.of('warning', 'my-new-project.md')[0].text).toContain('this file is not in a folder, so it is not on the site');
    const folder = site.of('warning', 'project/')[0].text;
    expect(folder).toContain('I don\'t read a folder called "project"');
    expect(folder).toContain('Did you mean "projects"?');
    expect(site.of('warning', 'projects/2025/')[0].text).toContain('Move its .md files up into projects');
    const page = site.of('warning', 'pages/abuot.md')[0].text;
    expect(page).toContain('the pages folder holds exactly three pages');
    expect(page).toContain('Did you mean "about.md"?');
    expect(site.of('warning', 'setings.yml')[0].text).toContain('If it is meant to be settings.yml, rename it to exactly that');
    expect(site.of('warning')).toHaveLength(5);
  });

  it('points at a CV that was uploaded under another name', async () => {
    const site = await loadTestSite({ 'files/cv.pdf': null, 'files/Farrel-CV-2025.pdf': 'x' });
    expect(site.site.cv).toBeNull();
    const [todo] = site.of('todo', 'files/');
    expect(todo.text).toContain('I found files/Farrel-CV-2025.pdf');
    expect(todo.text).toContain('rename it to cv.pdf');
  });

  it('says which file is missing when a link points into the files folder', async () => {
    const site = await loadTestSite({
      'projects/a-project.md': PROJECT.replace('summary:', 'links:\n  Poster: files/postr.pdf\nsummary:'),
      'settings.yml': settingsWith('GitHub:', '  CV: files/cv-2025.pdf'),
      'files/poster.pdf': 'x',
    });
    const [inItem] = site.of('warning', 'projects/a-project.md');
    expect(inItem.line).toBe(6);
    expect(inItem.text).toContain('the link "Poster" points to files/postr.pdf, but there is no file with that name in the files folder');
    expect(inItem.text).toContain('Did you mean "files/poster.pdf"?');
    expect(inItem.text).not.toContain('https://');
    const [inSettings] = site.of('warning', 'settings.yml');
    expect(inSettings.text).toContain('the link "CV" points to files/cv-2025.pdf');
    // Nothing is spelt nearly like it: the names that are there are listed instead.
    expect(inSettings.text).toContain('The files folder holds: cv.pdf, poster.pdf.');
  });
});

describe('the built-in settings', () => {
  it('name proteins that are bundled with the site', () => {
    const bundled = BUNDLED_MODELS.map((m) => m.id as string);
    for (const id of Object.values(PROTEIN_NAMES)) expect(bundled).toContain(id);
    expect(Object.keys(PROTEIN_NAMES)).toContain(DEFAULT_SETTINGS.protein);
    // The labels that name the proteins (wording.yml, group "proteins") are the same four,
    // and the built-in wording gives each the name its structure file carries.
    const camel = (name: string): string => name.replace(/-(\w)/g, (_dash, letter: string) => letter.toUpperCase());
    expect(Object.keys(DEFAULT_WORDING.proteins).sort()).toEqual(Object.keys(PROTEIN_NAMES).map(camel).sort());
    for (const [name, id] of Object.entries(PROTEIN_NAMES)) {
      const label = (DEFAULT_WORDING.proteins as Record<string, string>)[camel(name)];
      expect(label).toBe(BUNDLED_MODELS.find((m) => m.id === id)?.name);
    }
  });

  it('use colours that are readable (WCAG AA)', () => {
    for (const palette of [DEFAULT_SETTINGS['colours-light'], DEFAULT_SETTINGS['colours-dark']]) {
      for (const key of ['text', 'muted', 'accent'] as const) {
        expect(contrast(palette[key], palette.background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('the blog', () => {
  it('puts a post from the blog folder in the Blog section, with its own address', async () => {
    const site = await loadTestSite({
      'blog/why-proteins-fold.md': item('title: Why proteins fold\ntype: post\ndate: 2026-01-05\nsummary: A short note.'),
    });
    const post = site.site.items.find((i) => i.slug === 'why-proteins-fold');
    expect(post?.section).toBe('blog');
    expect(post?.path).toBe('/blog/why-proteins-fold');
    const blog = site.site.settings.menu.find((m) => m.id === 'blog');
    expect(blog).toMatchObject({ name: 'Blog', visible: true, count: 1 });
    expect(site.messages.filter((m) => m.level === 'error' || m.level === 'warning')).toEqual([]);
  });

  it('keeps the Blog section hidden, with a note on how to add it, when settings.yml has no block for it', async () => {
    const site = await loadTestSite({
      'settings.yml': SETTINGS.replace('  - section: blog\n    name: Blog\n    show: yes\n', ''),
      'blog/a-post.md': item('title: A post\ntype: post\ndate: 2026'),
    });
    expect(site.messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(site.site.settings.menu.find((m) => m.id === 'blog')?.visible).toBe(false);
    const notes = site.of('note', 'settings.yml').map((n) => n.text);
    expect(notes.some((t) => t.includes('the menu has no block for "blog"') && t.includes('- section: blog'))).toBe(true);
  });
});
