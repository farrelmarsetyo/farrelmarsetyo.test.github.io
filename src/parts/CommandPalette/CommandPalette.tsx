// CommandPalette: the search-and-commands window. Ctrl+K (Cmd+K on an Apple
// computer) or the Search button in the menu's toolbar opens it. Type to find
// a page, an item, a protein to fold or an action. The arrow keys, Home, End,
// Page Up and Page Down move through the list, Enter does what the row says,
// Escape or a click beside the window closes it. The protein keeps running
// behind it.
// Safe to change: the look in CommandPalette.css. The words are in
// my-site/wording.yml (palette). What can be found is listed in
// src/commands/commands.ts; which keys work anywhere is in src/commands/shortcuts.ts.
// Do not: give the rows their own Tab stops. The cursor stays in the text
// field the whole time and the field tells screen readers which row is marked.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { JSX, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { arrangeCommands, groupTitle, listCommands } from '../../commands/commands';
import type { Command } from '../../commands/commands';
import { highlight } from '../../commands/match';
import { useGlobalShortcuts } from '../../commands/shortcuts';
import { fill, wording } from '../../content';
import { layoutCommands, layoutStore } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { Glyph } from '../shared/Glyph';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import '../shared/shared.css';
import './CommandPalette.css';

/** A row's title, with the typed letters marked. */
function Title({ text, query }: { text: string; query: string }): JSX.Element {
  return (
    <span className="command-palette__title">
      {highlight(text, query).map((piece, index) => (piece.match ? <mark key={index}>{piece.text}</mark> : piece.text))}
    </span>
  );
}

export interface PaletteWindowProps {
  /** The id of the window's (hidden) heading. */
  titleId: string;
  /** Close the window. Called before a command runs, so that the command decides where focus ends up. */
  onClose(): void;
  /** For tests: the commands to offer. Left out: everything that makes sense right now. */
  commands?: readonly Command[];
  /** For tests: what is already typed. */
  initialQuery?: string;
}

/** Everything inside the window. Mounted afresh each time the window opens, so it always starts empty. */
export function PaletteWindow({ titleId, onClose, commands, initialQuery = '' }: PaletteWindowProps): JSX.Element {
  const words = wording.palette;
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  // Read once, when the window opens: the list shows what makes sense at that moment.
  const [all] = useState(() => commands ?? listCommands());
  const { sections, rows } = useMemo(() => arrangeCommands(query, all), [query, all]);
  const id = useId();
  const listId = `${id}list`;
  const optionId = (index: number): string => `${id}row-${index}`;
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  /** The marked row was moved with the keyboard and has to be scrolled into view. */
  const follow = useRef(false);
  const typed = query.trim() !== '';
  const last = rows.length - 1;

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  // Phones: the on-screen keyboard covers the lower part of the screen. Tell the
  // CSS how much is left, so the last rows of the list can still be scrolled to.
  useEffect(() => {
    const viewport = window.visualViewport;
    const frame = input.current?.closest('dialog');
    if (!viewport || !frame) return undefined;
    const fit = (): void => frame.style.setProperty('--palette-visible', `${Math.round(viewport.height)}px`);
    fit();
    viewport.addEventListener('resize', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      frame.style.removeProperty('--palette-visible');
    };
  }, []);

  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    const box = results.current;
    if (!box) return;
    // The first row brings its group heading with it; the last row the bottom edge.
    if (active <= 0) box.scrollTop = 0;
    else if (active >= last) box.scrollTop = box.scrollHeight;
    else document.getElementById(`${id}row-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, last, id]);

  const run = (command: Command): void => {
    onClose();
    command.run();
  };

  /** How many rows fit in the list: the step of Page Up and Page Down. */
  const pageSize = (): number => {
    const box = results.current;
    const row = box?.querySelector<HTMLElement>('[role="option"]');
    if (!box || !row || row.offsetHeight === 0) return 8;
    return Math.max(1, Math.floor(box.clientHeight / row.offsetHeight) - 1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // Keys with Alt, Ctrl or Cmd belong to the browser or a screen reader; a key that finishes a composed character is not a command.
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = active >= last ? 0 : active + 1;
        break;
      case 'ArrowUp':
        next = active <= 0 ? last : active - 1;
        break;
      case 'Home':
      case 'End':
        // With Shift these select the typed text, as in any text field.
        if (event.shiftKey) return;
        next = event.key === 'Home' ? 0 : last;
        break;
      case 'PageDown':
        next = Math.min(last, active + pageSize());
        break;
      case 'PageUp':
        next = Math.max(0, active - pageSize());
        break;
      case 'Enter': {
        event.preventDefault();
        const command = rows[active];
        if (command) run(command);
        return;
      }
      default:
        return;
    }
    event.preventDefault();
    if (last < 0) return;
    follow.current = true;
    setActive(next);
  };

  let index = -1;
  return (
    <div className="command-palette__window">
      <h2 className="visually-hidden" id={titleId}>
        {words.title}
      </h2>

      <div className="command-palette__head">
        <label className="command-palette__field">
          <Glyph name="prompt" className="command-palette__prompt" />
          <input
            className="command-palette__input"
            ref={input}
            type="text"
            role="combobox"
            aria-label={words.placeholder}
            aria-autocomplete="list"
            aria-expanded={rows.length > 0}
            aria-controls={rows.length > 0 ? listId : undefined}
            aria-activedescendant={rows.length > 0 ? optionId(active) : undefined}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              follow.current = true;
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          {/* The grey hint in the empty field. Drawn here, not by the browser, so a hint that does not fit ends in "…". The field's name for screen readers is its aria-label. */}
          {query === '' ? (
            <span className="command-palette__placeholder" aria-hidden="true">
              {words.placeholder}
            </span>
          ) : null}
        </label>
        <button className="ui-button ui-button--quiet command-palette__close" type="button" onClick={onClose}>
          {words.close}
        </button>
      </div>

      {/* A press in the list must not take the cursor out of the text field. */}
      <div className="command-palette__results ui-scroll" ref={results} onMouseDown={(event) => event.preventDefault()}>
        {rows.length === 0 ? (
          <p className="command-palette__empty">{fill(words.noResults, { query: query.trim() })}</p>
        ) : (
          <div className="command-palette__list" id={listId} role="listbox" aria-label={words.title}>
            {sections.map((section) => {
              const headingId = `${id}group-${section.group}`;
              return (
                <div className="command-palette__group" key={section.group} role="group" aria-labelledby={headingId}>
                  <div className="command-palette__heading ui-meta" id={headingId} role="presentation">
                    {groupTitle(section.group)}
                  </div>
                  {section.commands.map((command) => {
                    index++;
                    const at = index;
                    return (
                      <div
                        className="command-palette__row"
                        key={command.id}
                        id={optionId(at)}
                        role="option"
                        aria-selected={at === active}
                        onPointerMove={() => {
                          if (at !== active) setActive(at);
                        }}
                        onClick={() => run(command)}
                      >
                        <Title text={command.title} query={query} />
                        {command.detail ? <span className="command-palette__detail ui-meta">{command.detail}</span> : null}
                        {command.external ? (
                          <span className="command-palette__sign">
                            <Glyph name="external" />
                            <VisuallyHidden>{wording.accessibility.externalLink}</VisuallyHidden>
                          </span>
                        ) : null}
                        {command.shortcut ? <kbd className="command-palette__key">{command.shortcut}</kbd> : null}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="command-palette__foot ui-meta">
        <p className="command-palette__hints">
          <span>
            <kbd>{words.keyMove}</kbd> {words.hintMove}
          </span>
          <span>
            <kbd>{words.keyRun}</kbd> {words.hintRun}
          </span>
          <span>
            <kbd>{words.keyClose}</kbd> {words.hintClose}
          </span>
        </p>
        {/* Read aloud when it changes: how many rows match, or that nothing does. */}
        <p className="command-palette__count" role="status">
          {!typed ? null : rows.length === 0 ? (
            <VisuallyHidden>{fill(words.noResults, { query: query.trim() })}</VisuallyHidden>
          ) : (
            fill(rows.length === 1 ? words.resultCountOne : words.resultCountMany, { count: rows.length })
          )}
        </p>
      </div>
    </div>
  );
}

export function CommandPalette(): JSX.Element {
  useGlobalShortcuts();
  const open = useStore(layoutStore, (s) => s.paletteOpen);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  /** The press that led to a click started beside the window (not inside it and dragged out). */
  const pressedBeside = useRef(false);

  // showModal() keeps the keyboard inside, makes the page behind it inert,
  // closes on Escape and gives focus back to what had it before.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  const close = (): void => {
    // Closed here and now, so focus is back on the page before a command moves it somewhere else.
    if (dialog.current?.open) dialog.current.close();
    layoutCommands.closePalette();
  };

  const onPointerDown = (event: PointerEvent<HTMLDialogElement>): void => {
    pressedBeside.current = event.target === event.currentTarget;
  };
  const onClick = (event: MouseEvent<HTMLDialogElement>): void => {
    // The dimmed area around the window is the dialog element itself.
    if (event.target === event.currentTarget && pressedBeside.current) close();
  };

  return (
    <dialog
      className="command-palette"
      ref={dialog}
      aria-modal="true"
      aria-labelledby={titleId}
      // Escape: "cancel" comes at once, "close" a moment later. Noting the first lets Ctrl+K open the
      // window again straight away; the late "close" must then not shut the window that has just reopened.
      onCancel={layoutCommands.closePalette}
      onClose={(event) => {
        if (!event.currentTarget.open) layoutCommands.closePalette();
      }}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {open ? <PaletteWindow titleId={titleId} onClose={close} /> : null}
    </dialog>
  );
}
