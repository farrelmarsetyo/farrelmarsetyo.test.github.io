// Toolbar: the row of small buttons above the menu. From the left: hide the
// side columns, open every branch of the menu, close every branch, filter the
// menu, and (at the right) open the search-and-commands window (Ctrl+K, or
// Cmd+K on a Mac). On a wide screen the first four are signs made of
// characters; their names appear under the row when the pointer rests on one,
// when the keyboard is on one, and on a touch screen for a few seconds when
// one is tapped (what they do is undone with one more tap). On a
// phone there is room for words, so the buttons show their names instead of
// the signs. While the filter is in use, the filter box takes the place of the
// buttons.
// Safe to change: the look in Toolbar.css. The names are in
// my-site/wording.yml (toolbar), the signs in the same file (signs).
import { useEffect, useRef, useState } from 'react';
import type { JSX, PointerEvent as ReactPointerEvent, ReactNode, Ref } from 'react';
import { wording } from '../../content';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { MenuFilter } from '../MenuFilter/MenuFilter';
import { Glyph } from '../shared/Glyph';
import type { GlyphName } from '../shared/Glyph';
import { useShortcutHint } from '../shared/useShortcutHint';
import '../shared/shared.css';
import './Toolbar.css';

/** How long the name of a sign stays after a finger tapped it, ms. */
const TOUCH_TIP_MS = 3000;

interface ToolButtonProps {
  glyph: GlyphName;
  /** The button's name: read by screen readers and shown as a small note under the row. */
  label: string;
  /** The word the button shows on a phone, when the name is too long for the row. It should be part of the name. */
  word?: string;
  onClick(): void;
  /** There is nothing for the button to do right now (it stays reachable, greyed out). */
  idle?: boolean;
  /** A finger has just tapped this button: its name is shown for a moment (there is no pointer to rest on it). */
  touched?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
  /** Passed on as it is (the Shell looks for data-sidebars-toggle). */
  'data-sidebars-toggle'?: '';
}

function ToolButton({ glyph, label, word, onClick, idle = false, touched = false, className, ref, ...rest }: ToolButtonProps): JSX.Element {
  return (
    <button
      {...rest}
      className={className ? `toolbar__button ${className}` : 'toolbar__button'}
      type="button"
      ref={ref}
      aria-label={label}
      aria-disabled={idle ? true : undefined}
      data-touched={touched ? '' : undefined}
      data-tool={label}
      onClick={idle ? undefined : onClick}
    >
      <Glyph name={glyph} />
      {/* Phones show this in place of the sign (Toolbar.css). The spoken name is the aria-label either way. */}
      <span className="toolbar__word" aria-hidden="true">
        {word ?? label}
      </span>
      <span className="toolbar__tip" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

export function Toolbar(): JSX.Element {
  const filterOpen = useStore(layoutStore, (s) => s.menuFilterOpen);
  const openBranches = useStore(layoutStore, (s) => s.expanded.size);
  const shortcut = useShortcutHint();
  const filterButton = useRef<HTMLButtonElement>(null);
  const branches = layoutCommands.expandableSections().length;

  // Escape puts away the name shown under a button (it may cover the first
  // row of the menu) without moving the pointer or the keyboard. It comes
  // back when the pointer leaves the row or the keyboard moves on.
  const row = useRef<HTMLDivElement>(null);
  const [tipsAway, setTipsAway] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const element = row.current;
      if (element && (element.matches(':hover') || element.contains(document.activeElement))) setTipsAway(true);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  const showTipsAgain = (): void => setTipsAway(false);

  // A finger or a pen cannot rest on a sign to ask for its name: the name of the sign that was
  // tapped is shown for a few seconds, or until something else is touched.
  const [touched, setTouched] = useState<string | null>(null);
  useEffect(() => {
    if (touched === null) return undefined;
    const timer = window.setTimeout(() => setTouched(null), TOUCH_TIP_MS);
    const elsewhere = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !row.current?.contains(event.target)) setTouched(null);
    };
    document.addEventListener('pointerdown', elsewhere);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', elsewhere);
    };
  }, [touched]);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === 'mouse' || !(event.target instanceof Element)) return;
    setTouched(event.target.closest<HTMLElement>('[data-tool]')?.dataset.tool ?? null);
  };

  // Closing the filter box puts the keyboard back on the button that opened it.
  const wasOpen = useRef(filterOpen);
  useEffect(() => {
    if (wasOpen.current === filterOpen) return;
    wasOpen.current = filterOpen;
    if (!filterOpen) filterButton.current?.focus();
  }, [filterOpen]);

  return (
    <div
      className="toolbar"
      role="group"
      aria-label={wording.toolbar.label}
      ref={row}
      data-tips={tipsAway ? 'away' : undefined}
      onPointerDown={onPointerDown}
      onPointerLeave={showTipsAgain}
      onBlur={showTipsAgain}
    >
      {filterOpen ? (
        <MenuFilter />
      ) : (
        <>
          <div className="toolbar__tools">
            {/* data-sidebars-toggle: the Shell returns the keyboard here when the columns come back. */}
            <ToolButton className="toolbar__wide-only" glyph="hideSidebars" label={wording.toolbar.hideSidebars} touched={touched === wording.toolbar.hideSidebars} data-sidebars-toggle="" onClick={layoutCommands.toggleSidebars} />
            {branches === 0 ? null : (
              <>
                <ToolButton glyph="expandAll" label={wording.toolbar.expandAll} touched={touched === wording.toolbar.expandAll} idle={openBranches >= branches} onClick={layoutCommands.expandAll} />
                <ToolButton glyph="collapseAll" label={wording.toolbar.collapseAll} touched={touched === wording.toolbar.collapseAll} idle={openBranches === 0} onClick={layoutCommands.collapseAll} />
              </>
            )}
            <ToolButton glyph="filter" label={wording.toolbar.filterMenu} word={wording.toolbar.filterShort} ref={filterButton} onClick={layoutCommands.openMenuFilter} />
          </div>
          <button
            className="toolbar__button toolbar__search"
            type="button"
            aria-haspopup="dialog"
            aria-keyshortcuts={shortcut === wording.toolbar.shortcutMac ? 'Meta+K' : 'Control+K'}
            onClick={layoutCommands.openPalette}
          >
            <span className="toolbar__search-word">{wording.toolbar.search}</span>
            <kbd className="toolbar__keys">{shortcut}</kbd>
            <span className="toolbar__tip toolbar__tip--right" aria-hidden="true">
              {wording.toolbar.searchHint}
            </span>
          </button>
        </>
      )}
    </div>
  );
}
