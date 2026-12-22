// ViewerControls: the controls of the molecule viewer (View mode). Type a PDB
// id and press Load; choose how the structure is drawn and what its colours
// mean; let it spin, put the camera back, save a picture.
// It comes in two shapes, like the folding controls:
//   variant="panel"  a block for the bottom of the content column. Its
//                    height never changes with the structure, so the
//                    content above it stays where it is. ("Fold this one"
//                    and the notes about a structure are shown in the
//                    viewer's own corner: FoldOffer.tsx, MoleculeView.)
//   variant="bar"    one row for the bottom of a phone screen: the id field,
//                    Load, and "More" with everything else behind it,
//                    "Fold this one" included
// Safe to change: sizes and spacing in ViewerControls.css. The wording is in
// my-site/wording.yml (viewer).
// Do not: talk to the viewer from here directly. Loading goes through the
// address (showInViewer in src/routing/viewerRoute.ts), everything else through
// viewerCommands in src/state/viewerStore.ts, the same ones the keyboard uses.
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, JSX } from 'react';
import { fill, wording } from '../../content';
import { showInViewer } from '../../routing';
import { useStore } from '../../state/useStore';
import { viewerCommands, viewerStore } from '../../state/viewerStore';
import { COLOURINGS, REPRESENTATIONS } from '../../viewer/types';
import type { Colouring, Representation } from '../../viewer/types';
import { colouringName, representationName } from '../MoleculeView/viewerText';
import { FoldOffer, StyleNotes } from './FoldOffer';
import './ViewerControls.css';

/** The longest text the id field takes: room for a pasted address of an entry's page. */
const ID_FIELD_MAX = 300;

/** Is this a device with an on-screen keyboard and nothing else (a phone, a tablet without a keyboard)? */
function touchOnly(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
}

export interface ViewerControlsProps {
  variant: 'panel' | 'bar';
}

/** The PDB id field and its Load button. Enter in the field does the same as the button. */
function IdForm({ showLabel }: { showLabel: boolean }): JSX.Element {
  const words = wording.viewer;
  const shownId = useStore(viewerStore, (s) => s.id);
  const [text, setText] = useState(shownId ?? '');
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);

  // Another entry was opened some other way (a link, the command window, Back): the field follows.
  useEffect(() => {
    setText(shownId ?? '');
  }, [shownId]);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (text.trim() === '') {
      field.current?.focus();
      return;
    }
    showInViewer(text);
    // Phones: put the on-screen keyboard away, so the structure can be seen. Only where there is
    // such a keyboard: in a narrow window on a computer the keyboard keeps its place in the field.
    if (touchOnly()) field.current?.blur();
  };

  return (
    <form className="viewer-controls__form" onSubmit={submit}>
      <label className={showLabel ? 'viewer-controls__label' : 'visually-hidden'} htmlFor={fieldId}>
        {words.pdbIdLabel}
      </label>
      <div className="viewer-controls__entry">
        <input
          className="viewer-controls__input"
          id={fieldId}
          ref={field}
          type="text"
          value={text}
          placeholder={words.pdbIdPlaceholder}
          maxLength={ID_FIELD_MAX}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          onChange={(event) => setText(event.currentTarget.value)}
        />
        <button className="viewer-controls__button" type="submit">
          {words.load}
        </button>
      </div>
    </form>
  );
}

/** A drop-down with its label above it. */
function Choice<T extends string>(props: { label: string; value: T; options: readonly T[]; name(option: T): string; disabled?: boolean; onChoose(option: T): void }): JSX.Element {
  const id = useId();
  return (
    <div className="viewer-controls__choice">
      <label className="viewer-controls__label" htmlFor={id}>
        {props.label}
      </label>
      <span className="viewer-controls__select">
        <select
          id={id}
          value={props.value}
          disabled={props.disabled}
          onChange={(event) => {
            const chosen = props.options.find((option) => option === event.currentTarget.value);
            if (chosen !== undefined) props.onChoose(chosen);
          }}
        >
          {props.options.map((option) => (
            <option key={option} value={option}>
              {props.name(option)}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}

/** Drawing style and colouring, side by side. */
function StyleChoices(): JSX.Element {
  const words = wording.viewer;
  const representation = useStore(viewerStore, (s) => s.representation);
  const colouring = useStore(viewerStore, (s) => s.colouring);
  const simplified = useStore(viewerStore, (s) => s.status === 'ready' && s.facts?.detail === 'simplified');
  return (
    <div className="viewer-controls__choices">
      <Choice<Representation>
        label={words.representation}
        // A very large structure is drawn as a cartoon outline whatever was chosen: the control says so and waits.
        value={simplified ? 'cartoon' : representation}
        options={REPRESENTATIONS}
        name={representationName}
        disabled={simplified}
        onChoose={viewerCommands.setRepresentation}
      />
      <Choice<Colouring> label={words.colouring} value={colouring} options={COLOURINGS} name={colouringName} onChoose={viewerCommands.setColouring} />
    </div>
  );
}

/** Spin, Reset view, Save picture. */
function ViewButtons(): JSX.Element {
  const words = wording.viewer;
  const ready = useStore(viewerStore, (s) => s.status === 'ready');
  const spin = useStore(viewerStore, (s) => s.spin);
  const working = useStore(viewerStore, (s) => s.working);
  const id = useStore(viewerStore, (s) => s.id);
  // What became of the last "Save picture": nothing yet, saved (as which file), or failed.
  const [picture, setPicture] = useState<{ of: string | null; saved: boolean } | null>(null);

  const savePicture = (): void => {
    // A picture is being made already (it can take seconds without a graphics card).
    if (working) return;
    setPicture(null);
    void viewerCommands.saveScreenshot().then((saved) => setPicture({ of: id, saved }));
  };
  // The message belongs to the structure the picture was taken of.
  const outcome = ready && picture !== null && picture.of === id ? picture : null;

  return (
    <>
      <div className="viewer-controls__buttons">
        <button className="viewer-controls__button" type="button" aria-pressed={spin} onClick={() => viewerCommands.setSpin(!spin)}>
          {words.spin}
        </button>
        <button className="viewer-controls__button" type="button" disabled={!ready} onClick={viewerCommands.resetView}>
          {words.reset}
        </button>
        {/* Not switched off while it works: the keyboard would lose its place. It simply waits. */}
        <button className="viewer-controls__button" type="button" disabled={!ready} aria-disabled={ready && working ? true : undefined} onClick={savePicture}>
          {words.screenshot}
        </button>
      </div>
      {/* A failure is shown; a success is only read out (the browser shows the saved file itself). */}
      <p className={outcome?.saved ? 'visually-hidden' : 'viewer-controls__note'} role="status">
        {outcome === null ? null : outcome.saved ? fill(words.screenshotSaved, { file: `${outcome.of}.png` }) : words.screenshotFailed}
      </p>
    </>
  );
}

function Panel(): JSX.Element {
  return (
    <section className="viewer-controls viewer-controls--panel" aria-label={wording.viewer.controlsLabel}>
      <IdForm showLabel />
      <StyleChoices />
      <ViewButtons />
    </section>
  );
}

function Bar(): JSX.Element {
  const [moreOpen, setMoreOpen] = useState(false);
  const root = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const moreId = useId();
  const working = useStore(viewerStore, (s) => s.status === 'ready' && s.working);

  // A press outside the pop-up closes it, and so does Escape, wherever the keyboard is.
  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (root.current && event.target instanceof Node && !root.current.contains(event.target)) setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setMoreOpen(false);
      // The keyboard was inside the pop-up, which is gone now: back to the button that opened it.
      if (root.current?.contains(document.activeElement)) more.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  return (
    <section
      className="viewer-controls viewer-controls--bar"
      ref={root}
      aria-label={wording.viewer.controlsLabel}
      // The keyboard has gone on to another part of the page: the pop-up does not stay behind, lying over the structure.
      onBlur={(event) => {
        if (moreOpen && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
      }}
    >
      <div className="viewer-controls__row">
        <IdForm showLabel={false} />
        <button className="viewer-controls__button" type="button" ref={more} aria-expanded={moreOpen} aria-controls={moreOpen ? moreId : undefined} onClick={() => setMoreOpen((open) => !open)}>
          {wording.controls.more}
        </button>
      </div>
      {/* After the row in the page's order, so that Tab goes from "More" straight into it; CSS places it above the bar. */}
      {moreOpen ? (
        <div className="viewer-controls__more" id={moreId} role="group" aria-label={wording.controls.moreLabel}>
          <StyleChoices />
          <ViewButtons />
          {/* The pop-up lies over the corner where the viewer says "Working…": said here too, for the eye (the viewer's own line is the one read out). */}
          {working ? (
            <p className="viewer-controls__note viewer-controls__working" aria-hidden="true">
              {wording.viewer.working}
            </p>
          ) : null}
          <StyleNotes />
          <FoldOffer />
        </div>
      ) : null}
    </section>
  );
}

export function ViewerControls({ variant }: ViewerControlsProps): JSX.Element {
  return variant === 'bar' ? <Bar /> : <Panel />;
}
