// ProteinPicker: the button that shows which protein is folding and, when
// pressed, the list of proteins to choose from (name, PDB id, number of
// residues): the bundled ones, and after them any structure the visitor
// brought over from the molecule viewer with "Fold this one" during this
// visit (shown with the title of its PDB entry; forgotten on reload).
// Safe to change: the look in ProteinPicker.css. The wording is in
// my-site/wording.yml (controls; the line for a protein from the viewer is
// "from-viewer-detail" in the group viewer); the list of proteins comes from
// the bundled structures (npm run structures), not from this file.
// Keyboard: Enter, Space or an arrow key opens the list; arrows, Home, End or
// typing a name move through it; Enter or Space chooses; Escape closes.
import { useEffect, useId, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { fromViewerDetail } from '../../content/customFoldWording';
import { fillWording, foldWording } from '../../content/foldWording';
import { isCustomProtein, proteinCommands } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import './ProteinPicker.css';

export interface ProteinPickerProps {
  /** Short button showing only the PDB id (for the narrow bottom bar). */
  compact?: boolean;
  /** Which way the list opens. The controls sit at the bottom of the page, so the default is up. */
  placement?: 'up' | 'down';
  /** Called when the list opens (so that another pop-up next to it can close). */
  onOpen?: () => void;
}

/** Typing letters jumps to the protein whose name or id starts with them; forgotten after this pause, ms. */
const TYPE_AHEAD_MS = 700;

export function ProteinPicker({ compact = false, placement = 'up', onOpen }: ProteinPickerProps): JSX.Element {
  const proteins = useProteinStore((s) => s.proteins);
  const proteinId = useProteinStore((s) => s.proteinId);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();
  const optionId = (index: number): string => `${listId}-${index}`;

  const selectedIndex = Math.max(
    0,
    proteins.findIndex((p) => p.id === proteinId),
  );
  const selected = proteins[selectedIndex];

  const openList = (startAt: number): void => {
    setActive(Math.max(0, Math.min(proteins.length - 1, startAt)));
    setOpen(true);
    onOpen?.();
  };
  const close = (returnFocus: boolean): void => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };
  const choose = (index: number): void => {
    const protein = proteins[index];
    if (protein) proteinCommands.chooseProtein(protein.id);
    close(true);
  };

  // The open list takes the keyboard; a press anywhere else closes it.
  useEffect(() => {
    if (!open) return undefined;
    listRef.current?.focus();
    const onPointerDown = (event: PointerEvent): void => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && !root.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openList(selectedIndex);
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>): void => {
    const last = proteins.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        return;
      case 'Home':
        event.preventDefault();
        setActive(0);
        return;
      case 'End':
        event.preventDefault();
        setActive(last);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        choose(active);
        return;
      case 'Escape':
        event.preventDefault();
        // The list is closed; nothing further up (a pop-up around it) should close as well.
        event.stopPropagation();
        close(true);
        return;
      case 'Tab':
        setOpen(false);
        return;
      default:
        break;
    }
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
    const memory = typed.current;
    memory.text = event.timeStamp - memory.at > TYPE_AHEAD_MS ? event.key : memory.text + event.key;
    memory.at = event.timeStamp;
    const prefix = memory.text.toLowerCase();
    const found = proteins.findIndex((p) => p.name.toLowerCase().startsWith(prefix) || p.id.toLowerCase().startsWith(prefix));
    if (found >= 0) setActive(found);
  };

  // What a screen reader says for the button. It starts with the words the button shows, so that voice control finds it.
  // A protein from the molecule viewer is listed under its PDB id: that id is shown and said once, not twice.
  const namedById = selected !== undefined && selected.name === selected.id;
  const spokenName = selected
    ? fillWording(foldWording.controls.proteinShown, { name: namedById ? '' : selected.name, id: selected.id, n: selected.n })
        .replace(/\s+/g, ' ')
        .trim()
    : foldWording.controls.protein;
  const rootClass = `protein-picker protein-picker--${placement}${compact ? ' protein-picker--compact' : ''}`;

  return (
    <div className={rootClass} ref={rootRef}>
      <button
        className="protein-picker__button"
        type="button"
        ref={buttonRef}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={spokenName}
        onClick={() => (open ? close(false) : openList(selectedIndex))}
        onKeyDown={onButtonKeyDown}
      >
        {compact ? null : <span className="protein-picker__name">{selected?.name}</span>}
        {/* A real space between the two, so the button reads "Villin headpiece 1YRF" (what its spoken name starts with) and not one long word. */}
        {compact || namedById ? null : ' '}
        {namedById && !compact ? null : <span className="protein-picker__id">{selected?.id}</span>}
        <span className="protein-picker__caret" aria-hidden="true" />
      </button>
      {open ? (
        <ul
          className="protein-picker__list"
          id={listId}
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-label={foldWording.controls.protein}
          aria-activedescendant={optionId(active)}
          onKeyDown={onListKeyDown}
          onBlur={(event) => {
            // Focus went somewhere outside the picker (not back to its own button).
            if (!rootRef.current?.contains(event.relatedTarget)) setOpen(false);
          }}
        >
          {proteins.map((protein, index) => (
            <li
              className={`protein-picker__option${index === active ? ' protein-picker__option--active' : ''}${isCustomProtein(protein) ? ' protein-picker__option--from-viewer' : ''}`}
              key={protein.id}
              id={optionId(index)}
              role="option"
              aria-selected={protein.id === proteinId}
              onClick={() => choose(index)}
              onPointerMove={() => setActive(index)}
            >
              <span className="protein-picker__name">{protein.name}</span>
              <span className="protein-picker__detail">
                {isCustomProtein(protein) ? fromViewerDetail(protein.id, protein.n) : fillWording(foldWording.controls.proteinDetail, { id: protein.id, n: protein.n })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
