import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { countLabel, fill, visibleSections, wording } from '../../content';
import { RouterProvider, routes } from '../../routing';
import { NavTree, NavTreeView } from './NavTree';
import { viewTree } from './treeModel';
import type { TreeSection } from './treeModel';

const MENU: TreeSection[] = [
  { id: 'home', label: 'Home', to: '/', kind: 'none', leaves: [] },
  {
    id: 'research',
    label: 'Research',
    to: '/research',
    kind: 'items',
    leaves: [
      { key: 'crispr', label: 'CRISPR screen with a very long title that will not fit', to: '/research/crispr' },
      { key: 'muscle', label: 'Muscle notes', to: '/research/muscle' },
    ],
  },
  {
    id: 'about',
    label: 'About',
    to: '/about',
    kind: 'headings',
    leaves: [
      { key: 'bio', label: 'Bio', to: '/about', hash: 'bio' },
      { key: 'education', label: 'Education', to: '/about', hash: 'education' },
    ],
  },
  { id: 'contact', label: 'Contact', to: '/contact', kind: 'none', leaves: [] },
];

const at = (path: string, element: ReactElement): string => renderToString(<RouterProvider initialPath={path}>{element}</RouterProvider>);

interface Shown {
  expanded?: string[];
  filter?: string;
  path?: string;
  hash?: string;
}

function tree({ expanded = ['research', 'about'], filter = '', path = '/', hash = '' }: Shown = {}): string {
  const view = viewTree(MENU, { expanded: new Set(expanded), filter });
  return at(path, <NavTreeView view={view} filter={filter} currentPath={path} currentHash={hash} onToggle={() => undefined} />);
}

/** The opening tag of the first element whose tag contains this text. */
function tagWith(html: string, text: string): string {
  return new RegExp(`<[a-z]+[^>]*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*>`).exec(html)?.[0] ?? '';
}

describe('NavTreeView', () => {
  it('is a navigation landmark of nested lists with real links', () => {
    const html = tree();
    expect(html).toMatch(new RegExp(`^<nav[^>]*aria-label="${wording.menu.label}"`));
    expect(html.match(/<ul/g)).toHaveLength(3);
    for (const path of ['/', '/research', '/research/crispr', '/research/muscle', '/about', '/contact']) {
      expect(html).toContain(`href="${routes.hrefFor({ path })}"`);
    }
    expect(html).toContain(`href="${routes.hrefFor({ path: '/about', hash: 'education' })}"`);
    // No tree roles: the links and buttons speak for themselves.
    expect(html).not.toContain('role="tree');
  });

  it('gives each section with rows a button that says whether it is open and what it opens', () => {
    const html = tree({ expanded: ['about'] });
    const research = tagWith(html, `aria-label="${fill(wording.menu.branch, { section: 'Research' })}"`);
    expect(research).toContain('<button');
    expect(research).toContain('aria-expanded="false"');
    expect(research).toContain('aria-controls="menu--research-branch"');
    expect(tagWith(html, 'id="menu--research-branch"')).toContain('hidden');
    const about = tagWith(html, `aria-label="${fill(wording.menu.branch, { section: 'About' })}"`);
    expect(about).toContain('aria-expanded="true"');
    expect(tagWith(html, 'id="menu--about-branch"')).not.toContain('hidden');
    // Home and Contact have nothing under them: no button.
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain('[+]');
    expect(html).toContain('[-]');
  });

  it('shows the number of rows under a section, with words for screen readers', () => {
    const html = tree();
    expect(html).toContain(`<span aria-hidden="true">2</span><span class="visually-hidden"> ${countLabel(2)}</span>`);
    expect(html).toContain(`<span class="visually-hidden"> ${fill(wording.menu.headingsMany, { count: 2 })}</span>`);
    // Two sections have a number; Home and Contact have none.
    expect(html.match(/nav-tree-row__count/g)).toHaveLength(2);
  });

  it('carries the whole title of every row, however much of it fits', () => {
    const html = tree();
    expect(html).toContain('title="CRISPR screen with a very long title that will not fit"');
    expect(html).toContain('>CRISPR screen with a very long title that will not fit</span>');
    expect(html).toContain('title="Research"');
  });

  it('marks the open page, and the section that holds it', () => {
    const html = tree({ path: '/research/muscle' });
    expect(tagWith(html, 'id="menu--research--muscle"')).toContain('aria-current="page"');
    expect(html.match(/aria-current=/g)).toHaveLength(1);
    expect(tagWith(html, 'data-holds-current')).toContain('<li');
    // On the section's own page the section row is the open page, not a holder.
    const section = tree({ path: '/research' });
    expect(tagWith(section, 'id="menu--research"')).toContain('aria-current="page"');
    expect(section).not.toContain('data-holds-current');
  });

  it('marks the heading named in the address as the place on the open page', () => {
    const html = tree({ path: '/about', hash: 'education' });
    expect(tagWith(html, 'id="menu--about"')).toContain('aria-current="page"');
    expect(tagWith(html, 'id="menu--about--education"')).toContain('aria-current="location"');
    expect(tagWith(html, 'id="menu--about--bio"')).not.toContain('aria-current');
    // The same heading name on another page is not marked.
    expect(tree({ path: '/research', hash: 'education' })).not.toContain('aria-current="location"');
  });

  it('while filtering: only matching rows, the matching part marked, the true numbers kept', () => {
    const html = tree({ filter: 'crispr', expanded: [] });
    expect(html).toContain('<mark>CRISPR</mark> screen');
    expect(html).not.toContain('Muscle notes');
    expect(html).not.toContain('>Home<');
    expect(html).toContain(fill(wording.menu.filteredCount, { shown: 1, count: 2 }));
    // The filter decides what is open: the sign is shown, but it is not a button.
    expect(html).not.toContain('<button');
    expect(tagWith(html, 'id="menu--research-branch"')).not.toContain('hidden');
    // Screen readers hear how many rows match.
    expect(html).toContain(`role="status">${fill(wording.menu.matchesOne, { count: 1 })}</p>`);
  });

  it('says so when nothing matches', () => {
    const html = tree({ filter: 'zebra fish' });
    expect(html).toContain(fill(wording.menu.nothingFound, { query: 'zebra fish' }).replace(/"/g, '&quot;'));
    expect(html).not.toContain('<ul');
    expect(tagWith(html, 'role="status"')).not.toContain('visually-hidden');
  });

  it('keeps an empty, hidden status line ready when no filter is in use', () => {
    expect(tree()).toContain('<p class="nav-tree__status visually-hidden" role="status"></p>');
  });
});

describe("NavTree with today's my-site/", () => {
  it('shows every section that has something to show, all open at first', () => {
    const html = at('/', <NavTree />);
    for (const section of visibleSections()) {
      expect(html).toContain(`href="${routes.hrefFor({ path: section.path })}"`);
      expect(html).toContain(`>${section.name.replace(/&/g, '&amp;')}<`);
    }
    expect(html).not.toContain('aria-expanded="false"');
    expect(html).not.toContain('<mark>');
  });
});
