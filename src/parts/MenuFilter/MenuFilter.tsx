// MenuFilter: the small box that filters the menu while you type. It takes the
// place of the toolbar's buttons after "Filter menu" is pressed. It shows how
// many rows match; Escape empties it, and Escape again (or the × button)
// closes it. Down arrow moves to the first row of the menu; Enter opens the
// first row that matches.
// Safe to change: the look in MenuFilter.css. The words are in
// my-site/wording.yml (toolbar: filter-menu, clear-filter).
import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import { wording } from '../../content';
import { router } from '../../routing';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { NAV_TREE_ID, focusFirstMenuRow } from '../NavTree/NavTree';
import { firstMatch, menuSections, viewTree } from '../NavTree/treeModel';
import { Glyph } from '../shared/Glyph';
import '../shared/shared.css';
import './MenuFilter.css';

const NOTHING_OPEN: ReadonlySet<string> = new Set();

export function MenuFilter(): JSX.Element {
  const filter = useStore(layoutStore, (s) => s.menuFilter);
  const input = useRef<HTMLInputElement>(null);
  const view = viewTree(menuSections(), { expanded: NOTHING_OPEN, filter });

  // The box appears because its button was pressed: put the cursor in it.
  useEffect(() => {
    input.current?.focus();
  }, []);

  // Escape is caught on the box itself, before anything around it (the phone
  // sheet also closes on Escape) can react: first it empties the box, then it closes it.
  useEffect(() => {
    const field = input.current;
    if (!field) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      if (layoutStore.getState().menuFilter !== '') layoutCommands.setMenuFilter('');
      else layoutCommands.closeMenuFilter();
    };
    field.addEventListener('keydown', onKeyDown);
    return () => field.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="menu-filter" role="search" aria-label={wording.toolbar.filterMenu}>
      <Glyph name="filter" className="menu-filter__sign" />
      <input
        className="menu-filter__input"
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        ref={input}
        value={filter}
        aria-label={wording.toolbar.filterMenu}
        aria-controls={NAV_TREE_ID}
        placeholder={wording.toolbar.filterMenu}
        onChange={(event) => layoutCommands.setMenuFilter(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusFirstMenuRow();
          } else if (event.key === 'Enter') {
            const target = firstMatch(view, filter);
            if (target) router.navigate({ path: target.to, hash: target.hash });
          }
        }}
      />
      {/* The same number is read out by the menu itself (its status line). */}
      {view.filtering ? (
        <span className="menu-filter__count ui-meta" aria-hidden="true">
          {view.matchCount}
        </span>
      ) : null}
      <button className="menu-filter__close" type="button" aria-label={wording.toolbar.clearFilter} title={wording.toolbar.clearFilter} onClick={layoutCommands.closeMenuFilter}>
        <Glyph name="close" />
      </button>
    </div>
  );
}
