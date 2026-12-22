// NavTree: the menu, as a tree. The sections come from "menu" in
// my-site/settings.yml (order, names, which are shown). Under a section are
// its items; under About are the page's headings. The numbers are counted
// from the content. A section with nothing to show is not in the tree.
// While something is typed in the filter box, only the rows that match (and
// their sections) are shown.
// Built as plain nested lists of links, each section with a real button that
// opens and closes it, so it works with every screen reader and on phones.
// On top of that the arrow keys move between rows (Up, Down, Home, End; Right
// opens or steps in, Left closes or steps out).
// Safe to change: the look in NavTree.css and NavTreeRow.css. Labels are in
// my-site/wording.yml (menu).
import { useEffect } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { countLabel, fill, wording } from '../../content';
import type { SectionId } from '../../content';
import { useLocation } from '../../routing';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { NavTreeRow } from '../NavTreeRow/NavTreeRow';
import '../shared/shared.css';
import './NavTree.css';
import { highlight, isTreeKey, keyTarget, leafRowId, menuSections, sectionOfPath, sectionRowId, viewTree, visibleRows } from './treeModel';
import type { TreeSection, TreeView, ViewSection } from './treeModel';

/** The id of the menu in the page: the filter box points at it. */
export const NAV_TREE_ID = 'site-menu';

// The content never changes while the site is open, so the sections are worked out once.
const SECTIONS: readonly TreeSection[] = menuSections();

/**
 * Scrolls the menu, and only the menu, so that a row is in sight: in the
 * middle of the space under the toolbar when it was out of sight, untouched
 * when it could already be seen.
 */
export function revealMenuRow(row: Element): void {
  const scroller = row.closest<HTMLElement>('.ui-scroll');
  if (!scroller || scroller.clientHeight === 0) return;
  const box = scroller.getBoundingClientRect();
  const place = row.getBoundingClientRect();
  // The toolbar stays at the top of the scrolling box and covers what is under it.
  const style = getComputedStyle(scroller);
  const top = box.top + (Number.parseFloat(style.scrollPaddingTop) || 0);
  // The theme switch may be held at the bottom of the box and cover what is behind it.
  const bottom = box.bottom - (Number.parseFloat(style.scrollPaddingBottom) || 0);
  if (place.top >= top && place.bottom <= bottom) return;
  scroller.scrollTop += place.top + place.height / 2 - (top + bottom) / 2;
}

/** Puts the keyboard on the first row of the menu (Down arrow in the filter box). */
export function focusFirstMenuRow(): void {
  document.querySelector<HTMLElement>(`#${NAV_TREE_ID} .nav-tree-row__link`)?.focus();
}

/** The words read out with a section's number: "2 items", "3 sections". */
function spokenCount(section: ViewSection, filtering: boolean): string {
  const total = section.leaves.length;
  if (filtering) return fill(wording.menu.filteredCount, { shown: section.shown.length, count: total });
  if (section.kind === 'headings') return fill(total === 1 ? wording.menu.headingsOne : wording.menu.headingsMany, { count: total });
  return countLabel(total);
}

export interface NavTreeViewProps {
  view: TreeView;
  /** What is typed in the filter box. */
  filter: string;
  /** The page that is open, in content form ("/igem/igem-2025"). */
  currentPath: string;
  /** The heading in the address, without "#". */
  currentHash: string;
  onToggle(section: SectionId): void;
}

/** The tree itself, drawn from what it is given (NavTree below feeds it from the site's state). */
export function NavTreeView({ view, filter, currentPath, currentHash, onToggle }: NavTreeViewProps): JSX.Element {
  const { filtering } = view;
  const holder = sectionOfPath(view.sections, currentPath);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (!isTreeKey(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const row = event.target instanceof Element ? event.target.closest('.nav-tree-row__line') : null;
    const link = row?.querySelector<HTMLElement>('.nav-tree-row__link');
    if (!link) return;
    const action = keyTarget(visibleRows(view), link.id, event.key);
    if (action.kind === 'none') return;
    // The key did something here, so the column must not scroll as well.
    event.preventDefault();
    if (action.kind === 'toggle') onToggle(action.section);
    else document.getElementById(action.id)?.focus();
  };

  const matchesText = fill(view.matchCount === 1 ? wording.menu.matchesOne : wording.menu.matchesMany, { count: view.matchCount });

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys act on the links and buttons inside
    <nav className="nav-tree" id={NAV_TREE_ID} aria-label={wording.menu.label} onKeyDown={onKeyDown}>
      {/* Read out while the filter is in use; seen only when nothing matches. */}
      <p className={filtering && view.sections.length === 0 ? 'nav-tree__status ui-meta' : 'nav-tree__status visually-hidden'} role="status">
        {!filtering ? '' : view.sections.length === 0 ? fill(wording.menu.nothingFound, { query: filter.trim() }) : matchesText}
      </p>
      {view.sections.length === 0 ? null : (
        <ul className="nav-tree__list">
          {view.sections.map((section) => {
            const branchId = `${sectionRowId(section.id)}-branch`;
            const hasBranch = section.shown.length > 0;
            const total = section.leaves.length;
            return (
              <NavTreeRow
                key={section.id}
                id={sectionRowId(section.id)}
                to={section.to}
                label={section.label}
                pieces={filtering ? highlight(section.label, filter) : undefined}
                count={total === 0 ? undefined : filtering && hasBranch ? spokenCount(section, true) : String(total)}
                countLabel={total === 0 || (filtering && hasBranch) ? undefined : spokenCount(section, false)}
                holdsCurrent={holder === section.id && currentPath !== section.to}
                branch={
                  hasBranch
                    ? {
                        open: section.open,
                        label: fill(wording.menu.branch, { section: section.label }),
                        controls: branchId,
                        onToggle: section.canToggle ? () => onToggle(section.id) : undefined,
                      }
                    : undefined
                }
              >
                {hasBranch ? (
                  <ul className="nav-tree__branch" id={branchId} hidden={!section.open}>
                    {section.shown.map((leaf) => (
                      <NavTreeRow
                        key={leaf.key}
                        id={leafRowId(section.id, leaf.key)}
                        to={leaf.to}
                        hash={leaf.hash}
                        label={leaf.label}
                        pieces={filtering ? highlight(leaf.label, filter) : undefined}
                        depth={1}
                        currentPlace={leaf.hash !== undefined && leaf.hash === currentHash && leaf.to === currentPath}
                      />
                    ))}
                  </ul>
                ) : null}
              </NavTreeRow>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

export function NavTree(): JSX.Element {
  const expanded = useStore(layoutStore, (s) => s.expanded);
  const filter = useStore(layoutStore, (s) => s.menuFilter);
  const { route, hash } = useLocation();
  const holder = sectionOfPath(SECTIONS, route.path);

  // The menu always shows where you are: opening a page opens its section
  // (the visitor can close it again) and brings the page's row into sight.
  useEffect(() => {
    if (holder) layoutCommands.expandSection(holder);
    // The start page is the first row: there is nothing to look for, and the
    // name, bio and links above the menu stay in sight.
    if (route.kind === 'home') return undefined;
    const frame = requestAnimationFrame(() => {
      const menu = document.getElementById(NAV_TREE_ID);
      const row = menu?.querySelector('[aria-current="location"]') ?? menu?.querySelector('[aria-current="page"]');
      if (row) revealMenuRow(row);
    });
    return () => cancelAnimationFrame(frame);
  }, [holder, route.kind, route.path, hash]);

  return <NavTreeView view={viewTree(SECTIONS, { expanded, filter })} filter={filter} currentPath={route.path} currentHash={hash} onToggle={layoutCommands.toggleSection} />;
}
