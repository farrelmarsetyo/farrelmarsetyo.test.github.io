// ProteinStage: the area where the protein is drawn (the middle of the site).
// It reserves the space, shows a short message while the 3D code loads, and
// then hands the space to the live view. It also holds the text a screen
// reader reads for the canvas. In a browser that cannot show the live view
// (no WebGL) it shows a still drawing of the folded protein and says why.
// While the molecule viewer is shown instead (View mode) this part stays on
// the page, canvas included, but hidden: nothing is drawn and the simulation
// waits, exactly where it was, until Fold mode returns.
// Safe to change: the class names' styles in ProteinStage.css. The wording is
// in my-site/wording.yml (protein).
// Do not: render this part in more than one place at a time. There is one
// protein; it survives navigation because the canvas is created once and is
// only ever moved, never rebuilt.
import { useEffect, useId, useRef, useState } from 'react';
import type { JSX } from 'react';
import { proteinName } from '../../content';
import { fillWording, foldWording } from '../../content/foldWording';
import type { FoldStage } from '../../protein';
import { loadBundledModel } from '../../simulation/data';
import { proteinCommands, proteinStore } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import { StaticProtein } from '../StaticProtein/StaticProtein';
import type { StaticProteinModel } from '../StaticProtein/staticProteinPicture';
import './ProteinStage.css';

// One stage for the whole visit. It is created the first time the part appears
// and kept when the part goes away, so coming back does not restart anything.
let stage: FoldStage | null = null;
let loading: Promise<FoldStage | null> | null = null;
let currentHost: HTMLElement | null = null;
/** The part is on the page but hidden behind the molecule viewer: the stage waits (see rest()). */
let resting = false;
/** id of the element that describes the canvas, as the part last rendered it. */
let currentDescription = '';

/** Set by the developer test page only (see configureProteinStage). */
let testOptions: ProteinStageTestOptions = {};

export interface ProteinStageTestOptions {
  /** Another wait before the protein unfolds and refolds by itself, ms. */
  idleMs?: number;
  /** Behave as a browser without WebGL does: the still drawing instead of the live view. */
  withoutWebgl?: boolean;
}

/** What the shared state says when there is a drawing instead of a simulation: the folded protein, not moving. */
const STILL_DRAWING = { capability: 'static', phase: 'still', q: 1, rmsd: 0 } as const;

/** For the developer test page: must be called before the part first appears. The site itself never calls it. */
export function configureProteinStage(options: ProteinStageTestOptions): void {
  testOptions = options;
}

function loadStage(): Promise<FoldStage | null> {
  if (testOptions.withoutWebgl) {
    proteinStore.setState(STILL_DRAWING);
    return Promise.resolve(null);
  }
  loading ??= import('../../protein').then(
    (module) => {
      const made = new module.FoldStage({
        idleMs: testOptions.idleMs,
        label: foldWording.stage.label,
        residueLabel: (name, number) => fillWording(foldWording.stage.residue, { name, number }),
      });
      // No WebGL: there is no canvas to show and no simulation. The part draws the folded protein instead.
      if (made.capability === 'static') proteinStore.setState(STILL_DRAWING);
      stage = made;
      return made;
    },
    () => {
      // The 3D code did not arrive (offline, blocked): say so instead of leaving a blank area.
      proteinStore.setState({ capability: 'none' });
      return null;
    },
  );
  return loading;
}

function attach(host: HTMLElement, describedBy: string): void {
  currentHost = host;
  currentDescription = describedBy;
  resting = false;
  void loadStage().then((s) => {
    // The part may have gone, moved, or been put to rest while the code was loading.
    if (s && currentHost && !resting) s.mount(currentHost, currentDescription);
  });
}

/**
 * The molecule viewer is shown instead for now: the canvas stays where it is (its area is hidden by the
 * Shell) and drawing and the simulation wait. attach() with the same host carries on.
 */
function rest(host: HTMLElement): void {
  if (currentHost !== host) return;
  resting = true;
  stage?.hold();
}

function detach(host: HTMLElement): void {
  if (currentHost !== host) return;
  currentHost = null;
  resting = false;
  stage?.unmount();
}

/**
 * Let the fold view run in `host` if Fold mode is what the middle shows now. Returns what to call
 * when that stops being true (the molecule viewer takes the middle): the stage is then put to rest,
 * with its canvas left in place. Returns nothing, and does nothing, while View mode is shown.
 */
export function runFoldStageIn(host: HTMLElement | null, describedBy: string): (() => void) | undefined {
  // Asked of the store itself, not of what was last drawn: an address that opens the molecule
  // viewer is known a moment before this part hears of it, and the 3D code must not be
  // fetched and started only to be put away.
  if (!host || proteinStore.getState().mode !== 'fold') return undefined;
  // attach() puts the one canvas into this part (the first time) and lets drawing and the simulation
  // run; rest() holds both while the molecule viewer is shown. The canvas is never taken out for
  // that: it stays in this part, hidden with it, and the protein in it stays as it is.
  attach(host, describedBy);
  return () => rest(host);
}

/** The part that held the fold view has left the page: take the canvas out. */
export function removeFoldStageFrom(host: HTMLElement): void {
  detach(host);
}

/**
 * Get the folding simulation ready without showing it. "Fold this one" in the
 * molecule viewer needs this when the site was opened straight in View mode:
 * until then the simulation's code was never fetched. Nothing is drawn or
 * simulated before the part is shown (the stage holds until it is on the page).
 */
export function prepareProteinStage(): Promise<void> {
  return loadStage().then(() => undefined);
}

/** For the developer test page: the stage, once it exists. */
export function peekProteinStage(): FoldStage | null {
  return stage;
}

/** The still drawing of the chosen protein, for a browser without WebGL. */
function StillDrawing({ proteinId }: { proteinId: string }): JSX.Element {
  const [model, setModel] = useState<(StaticProteinModel & { id: string; name: string }) | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadBundledModel(proteinId).then(
      (loaded) => {
        if (!cancelled) setModel(loaded);
      },
      () => {
        // Offline: the sentence under the drawing still says what is going on.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [proteinId]);
  return (
    <div className="protein-stage__still">
      {model && model.id === proteinId ? (
        <StaticProtein model={model} label={fillWording(foldWording.stage.pictureLabel, { name: proteinName(model.id, model.name), n: model.n })} />
      ) : null}
    </div>
  );
}

export function ProteinStage(): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  const capability = useProteinStore((s) => s.capability);
  const phase = useProteinStore((s) => s.phase);
  const error = useProteinStore((s) => s.error);
  const proteinId = useProteinStore((s) => s.proteinId);
  const proteins = useProteinStore((s) => s.proteins);
  const protein = proteins.find((p) => p.id === proteinId);

  // Fold mode is what the middle shows (not the molecule viewer).
  const foldShown = useProteinStore((s) => s.mode === 'fold');

  useEffect(() => {
    // People who asked their device for less motion get the folded protein, still, and a button.
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (): void => proteinStore.setState({ reducedMotion: query.matches });
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Runs again whenever the middle switches between Fold and View (foldShown).
  useEffect(() => runFoldStageIn(hostRef.current, descriptionId), [descriptionId, foldShown]);

  // Only when this part itself leaves the page (it does not, on the site) is the canvas taken out.
  useEffect(() => {
    const host = hostRef.current;
    return () => {
      if (host) removeFoldStageFrom(host);
    };
  }, []);

  const still = capability === 'static';
  const message =
    capability === 'none'
      ? foldWording.stage.failed
      : still
        ? foldWording.stage.noWebgl
        : phase === 'error'
          ? (error ?? foldWording.stage.proteinFailed)
          : capability === 'pending' || phase === 'loading'
            ? foldWording.stage.loading
            : null;

  const play = (): void => {
    proteinCommands.playFolding();
    // The button is about to go: the keyboard moves on to the protein itself instead of falling back to the page.
    hostRef.current?.querySelector('canvas')?.focus();
  };

  return (
    <div className="protein-stage">
      {/* The live view puts its canvas in here. React never renders children into it. */}
      <div className="protein-stage__view" ref={hostRef} />
      {still ? <StillDrawing proteinId={proteinId} /> : null}
      {still ? null : (
        <p className="protein-stage__description" id={descriptionId}>
          {protein ? fillWording(foldWording.stage.description, { name: protein.name, n: protein.n }) : null} {foldWording.stage.keyboardHelp}
        </p>
      )}
      {message ? (
        <p className={`protein-stage__message${still ? ' protein-stage__message--below' : ''}`} role="status">
          {message}
        </p>
      ) : null}
      {phase === 'still' && !still ? (
        <button className="protein-stage__play" type="button" onClick={play}>
          {foldWording.stage.playFolding}
        </button>
      ) : null}
    </div>
  );
}
