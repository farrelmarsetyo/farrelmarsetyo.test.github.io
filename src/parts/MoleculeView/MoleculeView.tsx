// MoleculeView: the molecule viewer in the middle of the site (View mode).
// It shows one structure of the Protein Data Bank in 3D, with its id (a link
// to the entry's page), its title and three numbers in a corner. While an
// entry is on its way it says so in one quiet line; when an entry cannot be
// shown it says what happened and what to do next. It also holds the text a
// screen reader reads for the 3D view, and takes the arrow keys. On wide
// screens the bottom corner holds "Fold this one" (or the reason a structure
// cannot be folded) and the notes about how the structure is drawn; on
// phones those are behind "More" in the bottom bar.
// The viewer's own code (Mol*, a large file) is fetched the first time View
// mode is opened, never before.
// Safe to change: the look in MoleculeView.css. Every word is in
// my-site/wording.yml (viewer). The sentences are put together in viewerText.ts.
// Do not: render this part in more than one place, or load a structure from
// here. The address decides which structure is shown (src/routing/viewerRoute.ts);
// the buttons are in src/parts/ViewerControls.
import { useEffect, useId, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { fill, wording } from '../../content';
import { useBreakpoint } from '../../state/breakpoint';
import { layoutStore } from '../../state/layoutStore';
import { useProteinStore } from '../../state/useProteinStore';
import { useStore } from '../../state/useStore';
import { viewerCommands, viewerStore } from '../../state/viewerStore';
import type { MountedViewer } from '../../viewer';
import { VIEWER_CODE_SLOW_MS } from '../../viewer/limits';
import { FoldOffer, StyleNotes } from '../ViewerControls/FoldOffer';
import { Glyph } from '../shared/Glyph';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import '../shared/shared.css';
import './MoleculeView.css';
import { describeStructure, errorActions, errorMessage, factsLine, loadingMessage } from './viewerText';

export interface MoleculeViewProps {
  /** View mode is what the middle column shows right now. While false the part is hidden and draws nothing. */
  shown: boolean;
}

/** One press of an arrow key turns the structure by this much (radians). */
const TURN_STEP = 0.2;
/** One press of plus or minus changes the distance by this factor. */
const ZOOM_STEP = 1.25;

/**
 * The lines of the entry's text that come and go (the residue under the pointer, "Working…"). They are
 * not counted when the room the text takes is measured, or the structure would be fitted again every
 * time the pointer moves onto it.
 */
const PASSING_LINES = ['molecule-view__hovered', 'molecule-view__working'];

/**
 * How much of the 3D area's top left corner the entry's text covers: from that corner to the right edge
 * of its widest line and to the bottom of its last line (CSS px). 0 and 0 when there is no such text.
 */
function coveredCorner(host: HTMLElement | null, entry: HTMLElement | null): { width: number; height: number } {
  let width = 0;
  let height = 0;
  if (host && entry) {
    const area = host.getBoundingClientRect();
    for (const line of entry.children) {
      if (PASSING_LINES.some((name) => line.classList.contains(name))) continue;
      const box = line.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      width = Math.max(width, box.right - area.left);
      height = Math.max(height, box.bottom - area.top);
    }
  }
  return { width, height };
}

/** For the automatic browser checks only (?debug): the viewer that is mounted, if any. */
let mountedForChecks: MountedViewer | null = null;
export function peekMoleculeViewer(): MountedViewer | null {
  return mountedForChecks;
}

/**
 * A link to the entry's page at the Protein Data Bank. It opens in a new tab and says so.
 * `short`: on a phone, where the line shares its width with the Fold / View switch, only the id is
 * shown (the full words are still what a screen reader says).
 */
function EntryLink({ id, href, className, short = false }: { id: string; href: string; className?: string; short?: boolean }): JSX.Element {
  const words = fill(wording.viewer.entryLink, { id });
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {short ? (
        <>
          <span className="molecule-view__link-words">{words}</span>
          <span className="molecule-view__link-id" aria-hidden="true">
            {id}
          </span>
        </>
      ) : (
        words
      )}
      <Glyph name="external" className="molecule-view__sign" />
      <VisuallyHidden> ({wording.accessibility.externalLink})</VisuallyHidden>
    </a>
  );
}

export function MoleculeView({ shown }: MoleculeViewProps): JSX.Element {
  const words = wording.viewer;
  const hostRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedViewer | null>(null);
  /** The room the entry's text takes, as last measured (for a viewer that is mounted later). */
  const covered = useRef({ width: 0, height: 0 });
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const descriptionId = useId();
  const reducedMotion = useProteinStore((s) => s.reducedMotion);
  const reducedNow = useRef(reducedMotion);
  reducedNow.current = reducedMotion;

  // The viewer is asked for the first time View mode is shown, and then stays for the visit.
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (shown) setWanted(true);
  }, [shown]);

  // Fetch the viewer's code (a small file; Mol* itself follows with the first structure) and put it on the page.
  const [codeFailed, setCodeFailed] = useState(false);
  // The code has been asked for and, after a long wait, is neither here nor refused (a connection that stalled).
  const [codeSlow, setCodeSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const host = hostRef.current;
    if (!wanted || !host) return undefined;
    let gone = false;
    let viewer: MountedViewer | null = null;
    const slowTimer = setTimeout(() => {
      if (!gone && viewer === null) setCodeSlow(true);
    }, VIEWER_CODE_SLOW_MS);
    const arrived = (): void => {
      clearTimeout(slowTimer);
      if (!gone) setCodeSlow(false);
    };
    import('../../viewer/mountViewer').then(
      (module) => {
        arrived();
        if (gone) return;
        viewer = module.mountViewer(host, { reducedMotion: reducedNow.current });
        // Never two 3D views drawing at once: the viewer waits while Fold mode is shown.
        viewer.session.setPaused(!shownNow.current);
        viewer.session.setCoveredCorner(covered.current.width, covered.current.height);
        mounted.current = viewer;
        mountedForChecks = viewer;
        setCodeFailed(false);
      },
      () => {
        arrived();
        // The code did not arrive (offline, blocked): say so, with a way to try again.
        if (!gone) setCodeFailed(true);
      },
    );
    return () => {
      gone = true;
      clearTimeout(slowTimer);
      viewer?.unmount();
      if (mounted.current === viewer) mounted.current = null;
      if (mountedForChecks === viewer) mountedForChecks = null;
    };
  }, [wanted, attempt]);

  useEffect(() => {
    mounted.current?.session.setPaused(!shown);
  }, [shown]);

  useEffect(() => {
    mounted.current?.session.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  const status = useStore(viewerStore, (s) => s.status);
  const phase = useStore(viewerStore, (s) => s.phase);
  const slow = useStore(viewerStore, (s) => s.slow);
  // The id field is in a side column: while those are hidden, the empty viewer says how to get it back.
  const sidebarsHidden = useStore(layoutStore, (s) => s.sidebarsHidden);
  const fieldHidden = useBreakpoint() === 'desktop' && sidebarsHidden;
  const id = useStore(viewerStore, (s) => s.id);
  const title = useStore(viewerStore, (s) => s.title);
  const pageUrl = useStore(viewerStore, (s) => s.pageUrl);
  const facts = useStore(viewerStore, (s) => s.facts);
  const storeError = useStore(viewerStore, (s) => s.error);
  const working = useStore(viewerStore, (s) => s.working);
  const hovered = useStore(viewerStore, (s) => s.hovered);
  const representation = useStore(viewerStore, (s) => s.representation);
  const colouring = useStore(viewerStore, (s) => s.colouring);

  const ready = status === 'ready' && facts !== null && id !== null;
  // The viewer's own code failing to arrive is told like any other "the viewer could not be loaded".
  const error = codeFailed ? { kind: 'viewer-failed' as const, id: id ?? '', canShowAnyway: false, megabytes: 0, detail: 'the viewer code did not load' } : status === 'error' ? storeError : null;
  const actions = error ? errorActions(error, pageUrl) : null;
  const loading = error ? '' : loadingMessage({ status, phase, id, slow });
  // Either part of the viewer's code can be the one that is slow: the small first part (codeSlow) or Mol* itself (slow).
  const waitingLong = !error && (codeSlow || (loading !== '' && phase === 'starting' && slow));
  const description = describeStructure({ status, id, title, facts, representation, colouring });

  // The entry's text lies over the top left corner of the structure's area. The viewer is told how much
  // room it takes, so that it fits the structure clear of it (on a low area, such as a phone on its side,
  // the structure would otherwise lie under the text). Measured again whenever the text or its size changes.
  const entryShown = (ready || status === 'loading') && id !== null && !error;
  const modelCount = facts?.models ?? 0;
  useEffect(() => {
    const measure = (): void => {
      // Out of sight there is nothing to measure: what was measured last stays.
      if (!shownNow.current) return;
      covered.current = coveredCorner(hostRef.current, entryRef.current);
      mounted.current?.session.setCoveredCorner(covered.current.width, covered.current.height);
    };
    measure();
    const entry = entryRef.current;
    if (!entry || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(entry);
    return () => observer.disconnect();
  }, [shown, entryShown, ready, id, title, modelCount]);

  // "Try again" and "Show the outline" go away as soon as they are pressed (the message makes room for the
  // structure). The keyboard moves to the 3D area, where the structure is about to appear, instead of being
  // left on nothing.
  const keepKeyboard = (): void => hostRef.current?.focus({ preventScroll: true });

  const tryAgain = (): void => {
    keepKeyboard();
    if (codeFailed) {
      setCodeFailed(false);
      setAttempt((n) => n + 1);
    } else if (error) {
      viewerCommands.show(error.id);
    }
  };

  const showOutline = (): void => {
    if (!error) return;
    keepKeyboard();
    viewerCommands.show(error.id, { allowLarge: true });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!ready || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowLeft':
        viewerCommands.nudge(-TURN_STEP, 0);
        break;
      case 'ArrowRight':
        viewerCommands.nudge(TURN_STEP, 0);
        break;
      case 'ArrowUp':
        viewerCommands.nudge(0, TURN_STEP);
        break;
      case 'ArrowDown':
        viewerCommands.nudge(0, -TURN_STEP);
        break;
      case '+':
      case '=':
        viewerCommands.nudge(0, 0, ZOOM_STEP);
        break;
      case '-':
      case '_':
        viewerCommands.nudge(0, 0, 1 / ZOOM_STEP);
        break;
      case '0':
      case 'Home':
        viewerCommands.resetView();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div className="molecule-view" hidden={!shown} data-status={error ? 'error' : status}>
      {/* The viewer puts its canvas in here. React never renders children into it. */}
      <div
        className="molecule-view__host"
        ref={hostRef}
        role="application"
        aria-label={ready ? fill(words.canvasLabel, { id }) : words.title}
        aria-describedby={ready ? descriptionId : undefined}
        tabIndex={ready ? 0 : -1}
        onKeyDown={onKeyDown}
        // A press on the structure puts the keyboard on it, so the arrow keys work right after.
        onPointerDown={(event) => {
          if (ready) event.currentTarget.focus({ preventScroll: true });
        }}
      />
      <p className="visually-hidden" id={descriptionId}>
        {description}
      </p>

      {/* The entry, in the corner: id (a link to its page), title, three numbers. */}
      {entryShown ? (
        <div className="molecule-view__entry" ref={entryRef}>
          {pageUrl === '' ? <p className="molecule-view__id">{id}</p> : <EntryLink className="molecule-view__id" id={id} href={pageUrl} short />}
          {title.trim() === '' ? null : <p className="molecule-view__title">{title}</p>}
          {ready ? <p className="molecule-view__facts">{factsLine(facts)}</p> : null}
          {ready && facts.models > 1 ? <p className="molecule-view__facts">{fill(words.modelOneOf, { models: facts.models })}</p> : null}
          {/* Shown to the eye only: the pointer is not how a screen reader explores the page. */}
          {ready && hovered ? (
            <p className="molecule-view__hovered" aria-hidden="true">
              {fill(words.hovered, { residue: hovered.residue, number: hovered.number, chain: hovered.chain })}
            </p>
          ) : null}
          {/* For the eye, where it is looking and where no pop-up covers it; the status region below is what is read out. */}
          {ready && working ? (
            <p className="molecule-view__working" aria-hidden="true">
              {words.working}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* What can be done with this structure, and the notes about how it is drawn. (Phones show only the
          "Fold this one" button here; the notes are behind "More" in the bar: see MoleculeView.css.) */}
      {ready ? (
        <div className="molecule-view__corner">
          <StyleNotes />
          <FoldOffer />
        </div>
      ) : null}

      {/* One polite line for screen readers and the eye alike: loading, working, or what went wrong. */}
      <div className="molecule-view__status" role="status">
        {error && actions ? (
          <div className="molecule-view__message molecule-view__message--error">
            <p>{errorMessage(error)}</p>
            {actions.tryAgain || actions.showAnyway || actions.entryLink ? (
              <p className="molecule-view__actions">
                {actions.tryAgain ? (
                  <button className="ui-button" type="button" onClick={tryAgain}>
                    {words.tryAgain}
                  </button>
                ) : null}
                {actions.showAnyway ? (
                  <button className="ui-button" type="button" onClick={showOutline}>
                    {words.showAnyway}
                  </button>
                ) : null}
                {actions.entryLink ? <EntryLink className="molecule-view__link" id={error.id} href={pageUrl} /> : null}
              </p>
            ) : null}
          </div>
        ) : waitingLong ? (
          // Nothing has failed, but nothing can be done from here either except starting afresh.
          <div className="molecule-view__message molecule-view__message--error">
            <p>{words.viewerSlow}</p>
            <p className="molecule-view__actions">
              <button className="ui-button" type="button" onClick={() => window.location.reload()}>
                {words.reload}
              </button>
            </p>
          </div>
        ) : loading !== '' ? (
          <p className="molecule-view__message">{loading}</p>
        ) : status === 'idle' ? (
          <p className="molecule-view__message">{fieldHidden ? fill(words.emptySidebarsHidden, { button: wording.toolbar.showSidebars }) : words.empty}</p>
        ) : ready ? (
          // Not for the eye (the structure itself is there to see): a screen reader hears that it has arrived, and when it is being redrawn.
          <p className="visually-hidden">{working ? words.working : fill(words.shown, { id })}</p>
        ) : null}
      </div>
    </div>
  );
}
