// FoldOffer: what the molecule viewer says about folding the structure on
// screen. For a small single protein it is the button "Fold this one" with a
// line saying that the settings are estimated (or measured, for the proteins
// that come with the site). For any other structure it is one sentence saying
// why it cannot be folded here. If the site could not find out (a part of it
// did not load), it says so and offers "Check again".
// It is shown in two places: on wide screens in the bottom corner of the
// viewer, on phones behind "More" in the bottom bar.
// Safe to change: the look in ViewerControls.css (viewer-controls__fold,
// __note). The wording is in my-site/wording.yml (viewer: fold-…, cannot-fold-…).
// Do not: build the folding model here. The button calls foldThisOne.ts,
// which hands the structure to the simulation and switches to Fold mode.
import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { fill, wording } from '../../content';
import { foldCustomFailure } from '../../content/customFoldWording';
import { isBundledProtein } from '../../state/proteinStore';
import { useStore } from '../../state/useStore';
import { viewerCommands, viewerStore, viewerUiStore } from '../../state/viewerStore';
import { FOLD_MODE_ATTRIBUTE } from '../ModeSwitch/ModeSwitch';
import { cannotFoldReason } from '../MoleculeView/viewerText';
import { keepKeyboardPlace } from '../shared/focusable';
import './ViewerControls.css';
import { foldThisOne } from './foldThisOne';

/** After "Fold this one" the button is gone with the viewer: the keyboard moves on to the folding protein. */
function goToFoldView(): void {
  keepKeyboardPlace(() => {
    const canvas = document.querySelector<HTMLElement>('.protein-stage__view canvas');
    if (canvas && canvas.getClientRects().length > 0) return canvas;
    return document.querySelector<HTMLElement>(`[${FOLD_MODE_ATTRIBUTE}]`);
  });
}

/**
 * After "Check again" the button is gone (the answer takes its place). The keyboard moves on to "Fold this
 * one" when that is the answer; otherwise to the control that holds the answer ("More" on a phone, the 3D
 * view on a wide screen).
 */
function goToAnswer(foldButton: () => HTMLElement | null): void {
  keepKeyboardPlace(() => {
    const shown = (element: HTMLElement | null): HTMLElement | null => (element && element.getClientRects().length > 0 ? element : null);
    return (
      shown(foldButton()) ??
      shown(document.querySelector<HTMLElement>('.viewer-controls--bar .viewer-controls__row > [aria-expanded]')) ??
      document.querySelector<HTMLElement>('.molecule-view__host')
    );
  });
}

export function FoldOffer(): JSX.Element | null {
  const words = wording.viewer;
  const id = useStore(viewerStore, (s) => (s.status === 'ready' ? s.id : null));
  const foldable = useStore(viewerStore, (s) => (s.status === 'ready' ? s.foldable : null));
  const checkFailed = useStore(viewerStore, (s) => s.status === 'ready' && s.foldCheckFailed);
  const building = useStore(viewerUiStore, (s) => s.foldBuilding);
  const failedFor = useStore(viewerUiStore, (s) => s.foldFailedFor);
  const failedCode = useStore(viewerUiStore, (s) => s.foldFailedCode);
  // "Check again" was pressed here and the answer is on its way. The button stays where it is until then,
  // so the keyboard is not left on nothing while the question is asked.
  const [rechecking, setRechecking] = useState(false);
  const foldButton = useRef<HTMLButtonElement>(null);
  const answered = foldable !== null;
  useEffect(() => {
    if (!rechecking) return;
    if (checkFailed) {
      // It could not be asked again either: the button is still there, and so is the keyboard.
      setRechecking(false);
    } else if (answered) {
      setRechecking(false);
      goToAnswer(() => foldButton.current);
    }
  }, [rechecking, checkFailed, answered]);
  useEffect(() => setRechecking(false), [id]);

  if (id === null) return null;
  if (checkFailed || (rechecking && !answered)) {
    const recheck = (): void => {
      if (rechecking) return;
      setRechecking(true);
      viewerCommands.recheckFoldable();
    };
    return (
      <div className="viewer-controls__fold">
        <p className="viewer-controls__note">{words.foldCheckFailed}</p>
        {/* Not switched off while it asks: the keyboard would lose its place. It simply waits. */}
        <button className="viewer-controls__button" type="button" aria-disabled={rechecking ? true : undefined} onClick={recheck}>
          {words.foldCheckAgain}
        </button>
      </div>
    );
  }
  // Not known yet (the answer follows the picture by a moment): nothing to say.
  if (foldable === null) return null;
  if (!foldable.ok) return <p className="viewer-controls__note">{cannotFoldReason(foldable)}</p>;
  const press = (): void => {
    void foldThisOne().then((switched) => {
      if (switched) goToFoldView();
    });
  };
  return (
    <div className="viewer-controls__fold">
      <button className="viewer-controls__button" type="button" ref={foldButton} aria-disabled={building ? true : undefined} onClick={press}>
        {building ? words.foldBuilding : words.foldThisOne}
      </button>
      {/* The proteins that come with the site fold with their measured settings; everything else with estimates. */}
      <p className="viewer-controls__note">{isBundledProtein(id) ? words.foldThisOneHintBundled : words.foldThisOneHint}</p>
      <p className="viewer-controls__note viewer-controls__note--problem" role="status">
        {failedFor === id ? (foldCustomFailure({ ok: false, code: failedCode }) ?? fill(words.foldFailed, { id })) : null}
      </p>
    </div>
  );
}

/** The two notes about how the structure is drawn: a very large one as an outline only, and B-factor colouring without B-factors. */
export function StyleNotes(): JSX.Element | null {
  const words = wording.viewer;
  const colouring = useStore(viewerStore, (s) => s.colouring);
  const facts = useStore(viewerStore, (s) => (s.status === 'ready' ? s.facts : null));
  const simplified = facts?.detail === 'simplified';
  const flat = facts !== null && !facts.hasBFactors && colouring === 'b-factor';
  if (!simplified && !flat) return null;
  return (
    <>
      {simplified ? <p className="viewer-controls__note">{words.simplifiedNote}</p> : null}
      {flat ? <p className="viewer-controls__note">{words.noBFactorsNote}</p> : null}
    </>
  );
}
