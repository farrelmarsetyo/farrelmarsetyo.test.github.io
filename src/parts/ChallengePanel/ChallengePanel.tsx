// ChallengePanel: "Fold it yourself". Before a game it is one button (and the
// visitor's best time). During a game it shows the time and a Stop button on
// one row, then the game's score as a bar with the 90% goal marked, and how
// many pairs are locked. What to do is said until the first pair locks. After
// a win it shows the time and offers another go.
// Safe to change: the look in ChallengePanel.css. The wording is in
// my-site/wording.yml (challenge). The rules of the game (what counts as a win, how
// hard it is) are not here: they are in src/protein/director.
import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import { fillWording, foldWording, formatElapsed } from '../../content/foldWording';
import { CHALLENGE_WIN_Q, proteinCommands } from '../../state/proteinStore';
import { useProteinStore } from '../../state/useProteinStore';
import './ChallengePanel.css';

export interface ChallengePanelProps {
  /**
   * 'panel': for the column of controls; shows the start button when no game is on.
   * 'strip': a slim version above the bottom bar on small screens; shows nothing when no game is on.
   */
  variant?: 'panel' | 'strip';
  /** No live simulation (no WebGL, or it failed): the start button cannot do anything. */
  disabled?: boolean;
}

/** Reaching this share of native contacts wins. Shown as the mark on the bar; the director decides the win by the same number. */
const GOAL_PERCENT = Math.round(CHALLENGE_WIN_Q * 100);

export function ChallengePanel({ variant = 'panel', disabled = false }: ChallengePanelProps): JSX.Element | null {
  const active = useProteinStore((s) => s.challenge.active);
  const won = useProteinStore((s) => s.challenge.won);
  // Whole seconds only: the part redraws once a second, not on every tick of the clock.
  const seconds = useProteinStore((s) => Math.floor(s.challenge.elapsedMs / 1000));
  const elapsedMs = useProteinStore((s) => (s.challenge.won ? s.challenge.elapsedMs : 0));
  const best = useProteinStore((s) => s.challenge.best[s.proteinId]);
  // The game's own score (smoothed, and it stays where it was at the win), not the flickering live reading.
  const percent = useProteinStore((s) => Math.round(Math.max(0, Math.min(1, s.challenge.score)) * 100));
  const locked = useProteinStore((s) => s.challenge.locked);

  // Starting or stopping swaps the button that was just pressed for another one.
  // Keep the keyboard where the visitor was: on the first button of the new state.
  const rootRef = useRef<HTMLElement | null>(null);
  const setRoot = (element: HTMLElement | null): void => {
    rootRef.current = element;
  };
  const firstButtonRef = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  const stage = !active ? 'idle' : won ? 'won' : 'playing';
  const lastStage = useRef(stage);
  useEffect(() => {
    if (stage === lastStage.current) return;
    lastStage.current = stage;
    if (hadFocus.current) firstButtonRef.current?.focus();
    hadFocus.current = false;
  }, [stage]);
  const noteFocus = (): void => {
    // Called right before a button of this part changes the state.
    hadFocus.current = rootRef.current?.contains(document.activeElement) ?? false;
  };
  const start = (): void => {
    noteFocus();
    proteinCommands.startChallenge();
  };
  const stop = (): void => {
    noteFocus();
    proteinCommands.stopChallenge();
  };

  const bestText = best !== undefined ? fillWording(foldWording.challenge.best, { time: formatElapsed(best) }) : null;
  const time = formatElapsed(seconds * 1000);
  const isNewBest = won && best !== undefined && best >= elapsedMs;

  if (!active) {
    if (variant === 'strip') return null;
    return (
      <div className="challenge-panel challenge-panel--idle" ref={setRoot}>
        <button className="challenge-panel__button" type="button" ref={firstButtonRef} onClick={start} disabled={disabled}>
          {foldWording.challenge.start}
        </button>
        {bestText ? <span className="challenge-panel__best">{bestText}</span> : null}
      </div>
    );
  }

  return (
    <section
      className={`challenge-panel challenge-panel--${variant}${won ? ' challenge-panel--won' : ''}`}
      ref={setRoot}
      aria-label={foldWording.challenge.start}
    >
      <div className="challenge-panel__head">
        <strong className="challenge-panel__title" data-testid="challenge">
          {won ? fillWording(foldWording.challenge.won, { time }) : foldWording.challenge.start}
        </strong>
        {won ? (
          isNewBest ? <span className="challenge-panel__new-best">{foldWording.challenge.newBest}</span> : null
        ) : (
          <>
            <span className="challenge-panel__time">{fillWording(foldWording.challenge.elapsed, { time })}</span>
            <button className="challenge-panel__button challenge-panel__stop" type="button" ref={firstButtonRef} onClick={stop}>
              {foldWording.challenge.stop}
            </button>
          </>
        )}
      </div>
      {/* Said until the first pair locks: after that the player knows, and the column is needed for reading. */}
      {won || locked > 0 ? null : <p className="challenge-panel__instruction">{foldWording.challenge.instruction}</p>}
      <div className="challenge-panel__progress">
        <div
          className="challenge-panel__track"
          role="progressbar"
          aria-label={foldWording.readout.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={fillWording(foldWording.challenge.score, { percent })}
        >
          <div className="challenge-panel__fill" style={{ width: `${percent}%` }} />
          <div className="challenge-panel__goal" style={{ left: `${GOAL_PERCENT}%` }} />
        </div>
        {/* The game's own, steadied count: named "Score" so that it is not taken for the live "% folded" over the protein. */}
        <span className="challenge-panel__percent">{fillWording(foldWording.challenge.score, { percent })}</span>
        {won ? null : <span className="challenge-panel__locked">{fillWording(foldWording.challenge.locked, { count: locked })}</span>}
        <span className="challenge-panel__goal-label">{fillWording(foldWording.challenge.goal, { percent: GOAL_PERCENT })}</span>
      </div>
      {won ? (
        <div className="challenge-panel__foot">
          <button className="challenge-panel__button" type="button" ref={firstButtonRef} onClick={start}>
            {foldWording.challenge.again}
          </button>
          <button className="challenge-panel__button" type="button" onClick={stop}>
            {foldWording.challenge.done}
          </button>
          {bestText ? <span className="challenge-panel__best">{bestText}</span> : null}
        </div>
      ) : null}
      {/* Read aloud once, when the game is won. */}
      <p className="challenge-panel__announcer" role="status" aria-live="polite">
        {won ? fillWording(foldWording.challenge.won, { time }) : null}
      </p>
    </section>
  );
}
