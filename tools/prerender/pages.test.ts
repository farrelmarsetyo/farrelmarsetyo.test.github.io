import { describe, expect, it } from 'vitest';
import { createRoutes } from '../../src/routing/routes.ts';
import { BUNDLED_MODELS } from '../../src/simulation/data/index.ts';
import { PROJECT, SETTINGS, loadTestSite } from '../content/testSite.ts';
import { BUNDLED_PDB_IDS, NOT_FOUND_PATH, bodyText, listPages } from './pages.ts';

const WITH_STRUCTURE = PROJECT.replace('summary: One sentence.', 'summary: One sentence.\npdbId: 1crn');
const PUBLICATION = '---\ntitle: A paper\ntype: publication\ndate: 2024\nauthors: Test Person\nvenue: A journal\n---\n\n## Abstract\n\nWhat the paper found.\n';
const UNFINISHED = '---\ntitle: TODO\ntype: talk\ndate: TODO\nsummary: TODO\n---\n\nTODO\n';

async function pagesOf(files: Record<string, string | null> = {}, base = '/') {
  const { site } = await loadTestSite({ 'projects/a-project.md': WITH_STRUCTURE, 'publications/a-paper.md': PUBLICATION, 'talks-and-awards/unfinished.md': UNFINISHED, ...files });
  const pages = listPages(site, createRoutes(site, base));
  return { site, pages, paths: pages.map((page) => page.sitePath) };
}

describe('the list of pages the build writes', () => {
  it('has one page for the start page, every shown section, every finished item, About and Contact', async () => {
    const { pages, paths } = await pagesOf();
    expect(paths.slice(0, 7)).toEqual(['/', '/research/', '/publications/', '/about/', '/contact/', '/research/a-project/', '/publications/a-paper/']);
    expect(pages.find((page) => page.sitePath === '/')?.file).toBe('index.html');
    expect(pages.find((page) => page.sitePath === '/research/')?.file).toBe('research/index.html');
    expect(pages.find((page) => page.sitePath === '/research/a-project/')?.file).toBe('research/a-project/index.html');
    expect(pages.find((page) => page.sitePath === '/about/')?.file).toBe('about/index.html');
  });

  it('has the molecule viewer for the four proteins of the site and for every pdbId an item names', async () => {
    const { pages } = await pagesOf();
    const views = pages.filter((page) => page.kind === 'view');
    expect(views.map((page) => page.sitePath)).toEqual(['/view/', '/view/1L2Y/', '/view/1YRF/', '/view/1PGB/', '/view/1UBQ/', '/view/1CRN/']);
    expect(views.map((page) => page.file)).toContain('view/1CRN/index.html');
    // Nothing is drawn into them beforehand (the site draws the viewer from the address); a browser
    // without JavaScript gets the start page. They are not listed for search engines.
    expect(views.every((page) => page.renderPath === '/' && !page.drawn && !page.listed)).toBe(true);
    expect(views.find((page) => page.sitePath === '/view/1UBQ/')?.title).toBe('1UBQ in the molecule viewer · Test Person');
    expect(views.find((page) => page.sitePath === '/view/1UBQ/')?.description).toContain('1UBQ');
    expect(views.find((page) => page.sitePath === '/view/')?.title).toBe('Molecule viewer · Test Person');
  });

  it('knows the same four proteins as the simulation', () => {
    expect([...BUNDLED_PDB_IDS].sort()).toEqual(BUNDLED_MODELS.map((model) => model.id).sort());
  });

  it('ends with 404.html, which is the "page not found" page and is not listed', async () => {
    const { pages } = await pagesOf();
    const last = pages[pages.length - 1];
    expect(last).toMatchObject({ kind: 'not-found', file: '404.html', sitePath: NOT_FOUND_PATH, drawn: false, listed: false, title: 'Page not found · Test Person' });
    // Every page of the content itself is drawn into its file.
    expect(pages.filter((page) => !page.drawn).every((page) => page.kind === 'view' || page.kind === 'not-found')).toBe(true);
    expect(pages.filter((page) => page.drawn).map((page) => page.kind).sort()).toEqual(['home', 'item', 'item', 'page', 'page', 'section', 'section']);
    expect(pages.filter((page) => page.file === '404.html')).toHaveLength(1);
  });

  it('has no page for anything hidden: an item that says TODO, a section with "show: no" and its items', async () => {
    const hidden = SETTINGS.replace('  - section: publications\n    name: Publications\n    show: yes', '  - section: publications\n    name: Publications\n    show: no');
    const { paths, pages } = await pagesOf({ 'settings.yml': hidden });
    expect(paths).not.toContain('/publications/');
    expect(paths).not.toContain('/publications/a-paper/');
    expect(paths.some((path) => path.includes('unfinished'))).toBe(false);
    expect(paths.some((path) => path.startsWith('/talks-and-awards'))).toBe(false);
    for (const page of pages) expect(`${page.title} ${page.description}`).not.toContain('TODO');
  });

  it('writes every file name once', async () => {
    const { pages } = await pagesOf();
    expect(new Set(pages.map((page) => page.file)).size).toBe(pages.length);
  });

  it('does not put the base path into the file names or the addresses it keeps', async () => {
    const root = await pagesOf({}, '/');
    const repo = await pagesOf({}, '/some-repo/');
    expect(repo.pages.map((page) => [page.sitePath, page.file, page.renderPath])).toEqual(root.pages.map((page) => [page.sitePath, page.file, page.renderPath]));
  });

  it('describes each page from the content: bio, summary, text, item titles', async () => {
    const { pages } = await pagesOf();
    const by = (path: string) => pages.find((page) => page.sitePath === path);
    expect(by('/')?.title).toBe('Test Person');
    expect(by('/')?.description).toBe('A tagline. A short bio.');
    expect(by('/research/a-project/')).toMatchObject({ title: 'A project · Test Person', description: 'One sentence.', ogType: 'article', card: { kind: 'item', slug: 'a-project' } });
    // No summary: the start of the text, without its heading.
    expect(by('/publications/a-paper/')?.description).toBe('What the paper found.');
    expect(by('/research/')).toMatchObject({ description: 'Research: A project. Test Person.', card: { kind: 'section', section: 'research' } });
    // The About page: its text without the headings "Bio" and "Education".
    expect(by('/about/')?.description).toBe('Some words. More words.');
    expect(by('/contact/')?.description).toBe('Write to me.');
  });

  it('describes the person on the start page and the About page only', async () => {
    const { pages } = await pagesOf();
    expect(pages.filter((page) => page.aboutPerson).map((page) => page.sitePath)).toEqual(['/', '/about/']);
  });

  it('keeps a description to a sensible length', async () => {
    const long = PROJECT.replace('summary: One sentence.', `summary: ${'A long sentence about the project that keeps going. '.repeat(12).trim()}`);
    const { pages } = await pagesOf({ 'projects/a-project.md': long });
    const description = pages.find((page) => page.sitePath === '/research/a-project/')?.description ?? '';
    expect(description.length).toBeLessThanOrEqual(300);
    expect(description.length).toBeGreaterThan(100);
    expect(description.endsWith('.')).toBe(true);
  });

  it('leaves headings and link signs out of running text', () => {
    expect(bodyText('<h2 id="bio">Bio</h2>\n<p>Some <em>words</em>.</p><h3>More</h3><p>Then more.</p>')).toBe('Some words. Then more.');
    expect(
      bodyText('<p>See <a href="https://example.org" target="_blank">my lab<span class="ui-glyph text-link-sign" aria-hidden="true">-&gt;</span><span class="visually-hidden"> (opens in a new tab)</span></a>, R&amp;D.</p>'),
    ).toBe('See my lab, R&D.');
  });
});
